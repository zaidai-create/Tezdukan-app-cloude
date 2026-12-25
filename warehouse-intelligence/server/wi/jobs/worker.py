"""The background worker. It ties cameras, records, questions, messages and learning together.

    jobs         things to do once, kept in the database: a power cut loses nothing
    every …      small regular rounds that also catch what a job may have missed
    once a day   the morning's counts, the evening's summary

Three lanes work side by side, so reading a large bill never delays a question about the gate."""

from __future__ import annotations

import datetime as dt
import logging
import os
import shutil
import subprocess
import sys
import threading
from collections.abc import Callable, Mapping
from typing import Any

import psycopg

from ..assistant.talk import reply
from ..cloud import Cloud
from ..config import Settings
from ..core import matching, notify
from ..core.clock import is_open, local, today
from ..core.reports import low_stock
from ..db import Database, Row, Tx
from ..documents import intake
from ..learning import ask
from ..learning.loop import Learner
from ..whatsapp.client import WhatsApp
from ..whatsapp.talk import Talk

log = logging.getLogger("wi.worker")

LANES: dict[str, tuple[str, ...]] = {
    "match": ("match_movement", "match_window", "match_presence", "match_label", "gate_check", "ask_frame"),
    "talk": ("push", "wa_in", "wa_send", "wa_notice", "wa_question", "more_questions"),
    "think": ("read_document", "learn_check"),
}
WAIT = (10, 60, 300, 1800)  # seconds before a failed job is tried again
STUCK = dt.timedelta(minutes=30)


class Worker:
    def __init__(self, db: Database, s: Settings, wa: WhatsApp | None = None, reader: Any = None, night: Callable[[], None] | None = None, ring: Any = None):
        self.db, self.s = db, s
        self.wa = wa or WhatsApp(s)
        self.talk = Talk(db, s, self.wa, reply)
        self.learner = Learner(db, s)
        self.cloud = Cloud(db, s)
        self._reader, self._night, self._ring = reader, night or self._learn_eyes, ring
        self._child: subprocess.Popen[bytes] | None = None
        self._last: dict[str, float] = {}
        self._stop = threading.Event()
        self._news = {lane: threading.Event() for lane in LANES}

    # --- one job ------------------------------------------------------------------------------------------

    def run_one(self, kinds: tuple[str, ...], now: dt.datetime | None = None) -> str | None:
        """Takes the next job that is due. Returns its kind, or None when there is nothing to do."""
        now = now or dt.datetime.now(dt.UTC)
        job = self.db.one(
            """update wi.job set state = 'running', locked_at = now(), attempts = attempts + 1 where id = (
                 select id from wi.job where state = 'waiting' and run_at <= %s and kind = any(%s) order by run_at, id limit 1 for update skip locked) returning *""", (now, list(kinds)))
        if job is None:
            return None
        try:
            DO[job["kind"]](self, job["payload"], now)
        except Exception as e:  # one broken job must never stop the others
            self._failed(job, e, now)
        else:
            self.db.run("update wi.job set state = 'done', finished_at = now(), error = null where id = %s", (job["id"],))
        return str(job["kind"])

    def _failed(self, job: Row, e: Exception, now: dt.datetime) -> None:
        said = f"{type(e).__name__}: {e}"[:500]
        if job["attempts"] < job["max_attempts"]:
            wait = dt.timedelta(seconds=WAIT[min(job["attempts"], len(WAIT)) - 1])
            again = self.db.run("""update wi.job set state = 'waiting', run_at = %s, error = %s where id = %s and not exists (select 1 from wi.job j where j.state = 'waiting' and j.dedupe_key = wi.job.dedupe_key)""", (now + wait, said, job["id"]))
            if again:
                log.warning("%s will be tried again: %s", job["kind"], said)
                return
            said = f"A newer one took over. {said}"
        self.db.run("update wi.job set state = 'failed', finished_at = now(), error = %s where id = %s", (said, job["id"]))
        log.error("%s failed: %s", job["kind"], said, exc_info=e)

    def drain(self, now: dt.datetime | None = None, most: int = 1000) -> list[str]:
        """Everything that is due, one after the other. For tests and for `wi work --once`."""
        done: list[str] = []
        while len(done) < most and (kind := next((k for lane in LANES.values() if (k := self.run_one(lane, now))), None)):
            done.append(kind)
        return done

    # --- what each job does -----------------------------------------------------------------------------------

    def _movement(self, p: Row, now: dt.datetime) -> None:
        with self.db.tx() as tx:
            matching.match_movement(tx, p["movement"], now)
            self._ask_about(tx, p["movement"], now)

    def _ask_about(self, tx: Tx, movement: Any, now: dt.datetime) -> None:
        question = ask.about_movement(tx, movement, now)
        if question:
            self._ring_for_question(tx, question)

    def _more(self, job: Row, now: dt.datetime) -> None:
        """The owner has a free minute and wants to teach the system more than today's plan."""
        with self.db.tx() as tx:
            ask.plan(tx, now, extra=10)

    def _ring_for_question(self, tx: Tx, question: str) -> None:
        """Something at the gate may need an answer now. At most one ring in ten minutes."""
        if not tx.value("select exists (select 1 from wi.notification where kind = 'questions' and created_at > now() - interval '10 minutes')"):
            notify.remind_questions(tx)
        if self.wa.on:
            for person in tx.all("select id from wi.person where role = 'owner' and active and phone is not null"):
                tx.call("job_add", "wa_question", {"person": str(person["id"]), "only": question}, f"wa_question {question}")

    def _window(self, p: Row, now: dt.datetime) -> None:
        with self.db.tx() as tx:
            for kind in ("receiving", "dispatch"):
                if p.get(kind):
                    matching.match_window(tx, kind, p[kind], now)

    def _presence(self, p: Row, now: dt.datetime) -> None:
        with self.db.tx() as tx:
            matching.match_presence(tx, now)

    def _label(self, p: Row, now: dt.datetime) -> None:
        with self.db.tx() as tx:
            matching.match_label(tx, p["carton"], p["camera"], dt.datetime.fromisoformat(p["at"]))

    def _gate(self, p: Row, now: dt.datetime) -> None:
        with self.db.tx() as tx:
            for kind in ("receiving", "dispatch"):
                if p.get(kind):
                    matching.gate_check(tx, kind, p[kind])

    def _frame(self, p: Row, now: dt.datetime) -> None:
        with self.db.tx() as tx:
            ask.about_frame(tx, p["frame"], now)

    def _document(self, p: Row, now: dt.datetime) -> None:
        if self._reader is None:
            from ..documents.read import Reader

            self._reader = Reader()
        invoice = intake.read_document(self.db, self.s, self._reader, p["document"], self.cloud if self.cloud.on else None)
        self.talk.bill_read(p["document"], invoice)

    def _learn(self, p: Row, now: dt.datetime) -> None:
        self.learner.check(now)

    def _push(self, p: Row, now: dt.datetime) -> None:
        notify.push(self.db, self.s, p["notification"], self._ring)

    def _wa_in(self, p: Row, now: dt.datetime) -> None:
        self.talk.come_in(p["message"])

    def _wa_send(self, p: Row, now: dt.datetime) -> None:
        self.talk.send(p["message"])

    def _wa_notice(self, p: Row, now: dt.datetime) -> None:
        self.talk.notice(p["notification"])

    def _wa_question(self, p: Row, now: dt.datetime) -> None:
        self.talk.question(p["person"], p.get("saved"), p.get("problem"), p.get("only"))

    # --- regular rounds -------------------------------------------------------------------------------------------

    def round(self, now: dt.datetime | None = None) -> list[str]:
        """Whatever regular work is due. Each piece stands alone: one that fails does not stop the rest."""
        now = now or dt.datetime.now(dt.UTC)
        site = self.db.one("select * from wi.site")
        if site is None:
            return []
        done: list[str] = []

        def do(name: str, work: Callable[[], Any]) -> None:
            try:
                if work() is not False:
                    done.append(name)
            except Exception:
                log.exception("%s went wrong and will be tried again", name)

        def every(name: str, seconds: float, work: Callable[[], Any]) -> None:
            if now.timestamp() - self._last.get(name, 0) >= seconds:
                self._last[name] = now.timestamp()
                do(name, work)

        do("tell", lambda: self._in_tx(lambda tx: notify.tell_new(tx, now) or False))
        every("alive", 30, lambda: self.db.run("insert into wi.bookmark (name, at) values ('worker', extract(epoch from now())::bigint) on conflict (name) do update set at = excluded.at"))
        every("late questions", 30, lambda: self._late_questions(now))
        every("sweep", 300, lambda: self._in_tx(lambda tx: (matching.sweep(tx, now), matching.match_presence(tx, now))))
        every("questions", 600, lambda: self._in_tx(lambda tx: (ask.tidy(tx, now), ask.plan(tx, now))))
        every("learning", 3600, lambda: self.learner.check(now))
        every("left over", 600, self._left_over)
        every("clean", 6 * 3600, self._clean)
        every("disk", 1800, lambda: self._disk(now, site))
        start, end = self._hours(site)
        here = local(now, site)
        if here.isoweekday() in set(site["work_days"]):
            if here.time() >= start:
                do("morning", lambda: self._once_a_day("morning", here.date(), lambda tx: self._morning(tx, now)))
            if here.time() >= _earlier(end, 60) and _earlier(end, 60) > start:
                do("reminder", lambda: self._once_a_day("reminder", here.date(), notify.remind_questions))
        if here.time() >= end:
            do("summary", lambda: self._once_a_day("summary", here.date(), lambda tx: self._evening(tx, now, site)))
        if not is_open(now, site):
            do("night", lambda: self._once_a_day("night", (here - dt.timedelta(hours=12)).date(), lambda tx: self._night()))
        return done

    def _in_tx(self, work: Callable[[Tx], Any]) -> Any:
        with self.db.tx() as tx:
            return work(tx)

    def _once_a_day(self, name: str, day: dt.date, work: Callable[[Tx], Any]) -> Any:
        """Marked as done together with the work itself. If it fails, it is still due."""
        with self.db.tx() as tx:
            if tx.one("insert into wi.bookmark (name, day) values (%s, %s) on conflict (name) do update set day = excluded.day where wi.bookmark.day is distinct from excluded.day returning name", (name, day)) is None:
                return False
            return work(tx) or True

    @staticmethod
    def _hours(site: Mapping[str, Any]) -> tuple[dt.time, dt.time]:
        """When the morning and the evening are, also for a warehouse that never closes or closes after midnight."""
        start, end = site["work_start"], site["work_end"]
        return (dt.time(9), dt.time(21)) if start == end else (start, end if end > start else dt.time(23, 30))

    def _late_questions(self, now: dt.datetime) -> Any:
        """Movements that could not be asked about before because their pictures were not ready."""
        with self.db.tx() as tx:
            rows = tx.all("""select m.id from wi.movement m where m.verdict = 'pending' and (m.match_state = 'unmatched' or m.after_hours) and m.started_at > %s and m.started_at <= %s
                               and not exists (select 1 from wi.question q where q.kind = 'is_movement' and q.subject_id = m.id)
                               and exists (select 1 from wi.movement_view v join wi.evidence e on e.id in (v.snapshot_id, v.clip_id) and e.state = 'ready' where v.movement_id = m.id) order by m.started_at limit 40""", (now - dt.timedelta(days=1), now))
            for r in rows:
                self._ask_about(tx, r["id"], now)
        return len(rows) or False

    def _morning(self, tx: Tx, now: dt.datetime) -> None:
        matching.look_for_missing(tx, now)
        matching.plan_counts(tx, now=now)
        if n := tx.value("select count(*) from wi.stock_count where state = 'asked'"):
            notify.notify(tx, "counts", {"n": n}, "/count", "stock.count", "push")
        if n := len(low_stock(tx)):
            notify.notify(tx, "low_stock", {"n": n}, "/stock?low", "stock.adjust", "quiet")

    def _evening(self, tx: Tx, now: dt.datetime, site: Row) -> None:
        """On a day off only when something happened."""
        if local(now, site).isoweekday() not in set(site["work_days"]):
            a = now - dt.timedelta(hours=24)
            if not tx.value("""select exists (select 1 from wi.movement where started_at > %s) or exists (select 1 from wi."case" where opened_at > %s)""", (a, a)):
                return
        notify.daily_summary(tx, now)

    # --- housekeeping -----------------------------------------------------------------------------------------------

    def _left_over(self) -> Any:
        """Jobs that were running when the computer went off, and kinds nobody knows."""
        n = self.db.run("""update wi.job set state = 'failed', finished_at = now(), error = coalesce(error, 'Interrupted') where state = 'running' and locked_at < now() - %s and (attempts >= max_attempts
                             or exists (select 1 from wi.job j where j.state = 'waiting' and j.dedupe_key = wi.job.dedupe_key))""", (STUCK,))
        n += self.db.run("update wi.job set state = 'waiting', run_at = now() where state = 'running' and locked_at < now() - %s", (STUCK,))
        n += self.db.run("update wi.job set state = 'failed', finished_at = now(), error = 'Unknown kind of job' where state = 'waiting' and kind <> all(%s)", ([k for lane in LANES.values() for k in lane],))
        return n or False

    def _clean(self) -> None:
        self.db.run("delete from wi.job where state = 'done' and finished_at < now() - interval '7 days' or state = 'failed' and finished_at < now() - interval '60 days'")
        self.db.run("delete from wi.shadow_score where movement_id in (select id from wi.movement where started_at < now() - interval '120 days')")
        self.db.run("delete from wi.visible_count where at < now() - interval '400 days'")
        self.db.call("request_tidy")

    def _disk(self, now: dt.datetime, site: Row) -> Any:
        free = shutil.disk_usage(self.s.data).free / 1e9
        if free >= 8:
            return False
        return self._once_a_day("disk", today(site, now), lambda tx: notify.notify(tx, "disk", {"n": round(free, 1)}, "/system", "settings.manage", "urgent"))

    def _learn_eyes(self) -> None:
        """Teaching the detector needs all of the computer, so it gets its own process and the lowest priority."""
        if self._child is None or self._child.poll() is not None:
            last: dict[str, Any] = {"creationflags": subprocess.IDLE_PRIORITY_CLASS} if sys.platform == "win32" else {}
            polite = [] if last else ["nice", "-n", "19"]
            self._child = subprocess.Popen([*polite, sys.executable, "-m", "wi", "learn"], env=os.environ | {"OMP_NUM_THREADS": str(os.cpu_count() or 2)}, **last)

    # --- for ever ----------------------------------------------------------------------------------------------------

    def start(self) -> list[threading.Thread]:
        # What was running when the program stopped has to be done again.
        self.db.run("""update wi.job set state = 'failed', finished_at = now(), error = 'A newer one took over' where state = 'running' and exists (select 1 from wi.job j where j.state = 'waiting' and j.dedupe_key = wi.job.dedupe_key)""")
        self.db.run("update wi.job set state = 'waiting', run_at = now() where state = 'running'")
        self.s.folder("documents")
        threads = [threading.Thread(target=self._lane, args=(name, kinds), name=f"lane {name}", daemon=True) for name, kinds in LANES.items()]
        threads += [threading.Thread(target=self._rounds, name="rounds", daemon=True), threading.Thread(target=self._listen, name="listen", daemon=True)]
        for t in threads:
            t.start()
        return threads

    def stop(self) -> None:
        self._stop.set()
        for news in self._news.values():
            news.set()
        if self._child is not None and self._child.poll() is None:
            self._child.terminate()

    def _lane(self, name: str, kinds: tuple[str, ...]) -> None:
        news = self._news[name]
        while not self._stop.is_set():
            try:
                news.clear()
                if self.run_one(kinds) is None:
                    news.wait(2.0)  # jobs that become due by the clock announce themselves to nobody
            except Exception:
                log.exception("lane %s stumbled", name)
                self._stop.wait(5)

    def _rounds(self) -> None:
        while not self._stop.wait(1.0):
            try:
                self.round()
            except Exception:
                log.exception("a round went wrong")
                self._stop.wait(5)

    def _listen(self) -> None:
        """Wakes the lanes at once when a new job is written down."""
        while not self._stop.is_set():
            try:
                with psycopg.connect(self.db.url, autocommit=True) as c:
                    c.execute("listen wi_jobs")
                    while not self._stop.is_set():
                        for n in c.notifies(timeout=5.0, stop_after=1):
                            for lane, kinds in LANES.items():
                                if n.payload in kinds:
                                    self._news[lane].set()
            except psycopg.Error as e:
                log.warning("the line to the database was cut: %s", e)
                self._stop.wait(2)


DO: dict[str, Callable[[Worker, Row, dt.datetime], None]] = {
    "match_movement": Worker._movement, "match_window": Worker._window, "match_presence": Worker._presence, "match_label": Worker._label, "gate_check": Worker._gate, "ask_frame": Worker._frame,
    "read_document": Worker._document, "learn_check": Worker._learn, "push": Worker._push, "wa_in": Worker._wa_in, "wa_send": Worker._wa_send, "wa_notice": Worker._wa_notice, "wa_question": Worker._wa_question,
    "more_questions": Worker._more,
}


def _earlier(t: dt.time, minutes: int) -> dt.time:
    m = max(0, t.hour * 60 + t.minute - minutes)
    return dt.time(m // 60, m % 60)


def run(s: Settings, stop: threading.Event | None = None) -> None:
    """Runs until the service is stopped."""
    db = Database(s.worker_db, max_size=8).open()
    w = Worker(db, s)
    w.start()
    try:
        (stop or threading.Event()).wait()
    finally:
        w.stop()
        db.close()
