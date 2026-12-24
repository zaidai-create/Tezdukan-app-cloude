/** Yes or no. The answers given here are the only thing the cameras ever learn from. */
import { Check, CircleHelp, Sparkles, X } from "lucide-react";
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { act, get, post } from "../lib/api.ts";
import { refresh, useData } from "../lib/data.ts";
import { A, useTitle } from "../lib/route.tsx";
import { many, moment, num, t } from "../lib/say.ts";
import { askReason } from "../lib/words.ts";
import { B, complain, Empty, Head, say, Trouble, Wait } from "../ui/bits.tsx";
import { type Frame, MarkedPicture, MarkEditor, shownMarks } from "../ui/boxes.tsx";
import { MovementFilm } from "../ui/film.tsx";
import { type Carried, Way } from "../ui/rows.tsx";

interface Question {
  id: string;
  kind: "is_movement" | "boxes_right" | "is_product";
  reason: string;
  score: number | null;
  text: string;
  movement: Carried | null;
  frame: Frame | null;
  photo: { id: string; evidence_id: string } | null;
  /** Not asked by the system: shown because it looks like one it had wrong, or taken back to be answered anew. */
  extra?: "alike" | "again";
}
interface Questions {
  waiting: number;
  questions: Question[];
  answered: { month: number; total: number };
}
type Answer = "yes" | "no" | "unsure";

export function ReviewScreen() {
  useTitle(t("Yes or no", "ہاں یا نہیں"));
  const { data, error, reload } = useData<Questions>("/api/questions?limit=20");
  const done = useRef(new Set<string>());
  const [extra, setExtra] = useState<Question[]>([]);
  const [now, setNow] = useState<Question | null>(null);
  const [given, setGiven] = useState(0);
  const [fix, setFix] = useState(false);

  // The card in front stays until it is answered, whatever arrives in the meantime.
  useEffect(() => {
    if (now) return;
    const next = extra[0] ?? data?.questions.find((q) => !done.current.has(q.id));
    if (!next) return;
    if (extra[0]) setExtra(extra.slice(1));
    setFix(false);
    setNow(next);
  }, [now, data, extra]);

  const answer = useCallback(
    (a: Answer) => {
      if (!now) return;
      const q = now;
      if (q.kind === "boxes_right" && a === "no") return setFix(true);
      done.current.add(q.id);
      setNow(null);
      setGiven((n) => n + 1);
      const send = q.extra && q.movement ? act("movement_review", { movement: q.movement.id, answer: a }) : act("question_answer", { question: q.id, answer: a });
      void send
        .then(async () => {
          const guess = q.score == null ? null : q.score >= 0.5 ? "yes" : "no";
          const surprise = q.kind === "is_movement" && guess && a !== "unsure" && a !== guess;
          say(surprise ? t("Saved. The AI had it wrong: this answer helps most.", "محفوظ۔ اے آئی غلط تھا: یہی جواب سب سے زیادہ کام کا ہے۔") : t("Saved", "محفوظ"), {
            undo: q.movement ? { label: t("Change", "بدلیں"), run: () => setExtra((x) => [{ ...q, extra: "again" }, ...x]) } : undefined,
          });
          if (surprise && q.movement && q.extra !== "alike") {
            const rows = await get<Carried[]>(`/api/movement/${q.movement.id}/alike`);
            const more = rows.filter((m) => m.views.length && !done.current.has(m.id)).slice(0, 3);
            for (const m of more) done.current.add(m.id);
            setExtra((x) => [...x, ...more.map((m): Question => ({ id: m.id, kind: "is_movement", reason: "alike", score: m.score, text: q.text, movement: m, frame: null, photo: null, extra: "alike" }))]);
          }
        })
        .catch((e) => {
          done.current.delete(q.id);
          complain(e);
          reload();
        });
      if ((data?.questions.filter((x) => !done.current.has(x.id)).length ?? 0) < 3) reload();
    },
    [now, data, reload],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (fix || e.target instanceof HTMLInputElement) return;
      const a = ({ ArrowLeft: "no", ArrowRight: "yes", ArrowDown: "unsure" } as const)[e.key as "ArrowLeft"];
      if (a) {
        e.preventDefault();
        answer(a);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [answer, fix]);

  const left = (data?.waiting ?? 0) + extra.length;
  return (
    <div className="page slim review">
      <Head title={t("Yes or no", "ہاں یا نہیں")} under={data && (now ? t(`${num(Math.max(1, left))} waiting. You answered ${num(data.answered.month)} this month.`, `${num(Math.max(1, left))} باقی۔ اس مہینے آپ نے ${num(data.answered.month)} جواب دیے۔`) : undefined)} />
      {now ? (
        now.kind === "boxes_right" && now.frame && fix ? (
          <div className="card">
            <MarkEditor
              frame={now.frame}
              onCancel={() => setFix(false)}
              onSave={async (marks) => {
                await act("frame_fix", { frame: now.frame?.id, boxes: marks.map((b) => [b[0], b[2], b[3], b[4], b[5]]) });
                done.current.add(now.id);
                setGiven((n) => n + 1);
                setNow(null);
                say(t("Saved. Corrected pictures teach the most.", "محفوظ۔ درست کی ہوئی تصویریں سب سے زیادہ سکھاتی ہیں۔"));
              }}
            />
          </div>
        ) : (
          <QuestionCard key={now.id + (now.extra ?? "")} q={now} onAnswer={answer} />
        )
      ) : error && !data ? (
        <Trouble error={error} again={reload} />
      ) : !data ? (
        <Wait />
      ) : (
        <div className="card">
          <Empty icon={given ? Check : CircleHelp} title={given ? t(`Done. ${many(given, "answer", "answers", "جواب")} given`, `مکمل۔ ${num(given)} جواب دیے`) : t("No questions now", "ابھی کوئی سوال نہیں")}>
            <p>{t("The system asks only when an answer helps it, or when goods are at stake.", "سسٹم صرف تب پوچھتا ہے جب جواب سے اسے فائدہ ہو یا مال کا معاملہ ہو۔")}</p>
            <div className="row wrap">
              <B icon={Sparkles} run={() => post("/api/questions/more").then(() => refresh("/api/questions"))} done={t("Looking for useful ones", "کام کے سوال ڈھونڈے جا رہے ہیں")}>
                {t("Give me ten more", "دس اور دیں")}
              </B>
              <A to="/learning" className="b quiet">
                {t("What has it learned?", "اس نے کیا سیکھا؟")}
              </A>
            </div>
          </Empty>
        </div>
      )}
    </div>
  );
}

function QuestionCard({ q, onAnswer }: { q: Question; onAnswer: (a: Answer) => void }) {
  const [drag, setDrag] = useState(0);
  const from = useRef<[number, number] | null>(null);
  const lean = Math.abs(drag) > 90 ? (drag > 0 ? "yes" : "no") : null;
  const m = q.movement;
  const at = m?.at ?? q.frame?.at;
  const end = (e: PointerEvent) => {
    if (!from.current) return;
    const dx = e.clientX - from.current[0];
    from.current = null;
    setDrag(0);
    if (Math.abs(dx) > 90) onAnswer(dx > 0 ? "yes" : "no");
  };
  return (
    <>
      <div
        className={`ask-card${lean ? ` ${lean}` : ""}`}
        style={{ transform: drag ? `translateX(${drag}px) rotate(${drag / 60}deg)` : undefined, transition: drag ? "none" : undefined }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" || (e.target as Element).closest("button, a, .marks")) return;
          from.current = [e.clientX, e.clientY];
        }}
        onPointerMove={(e) => {
          if (!from.current) return;
          const dx = e.clientX - from.current[0];
          if (Math.abs(e.clientY - from.current[1]) > 60 && Math.abs(dx) < 40) {
            from.current = null;
            setDrag(0);
          } else if (Math.abs(dx) > 8) setDrag(dx);
        }}
        onPointerUp={end}
        onPointerCancel={() => {
          from.current = null;
          setDrag(0);
        }}
      >
        {m?.views[0] && <MovementFilm view={m.views[0]} />}
        {q.frame && <MarkedPicture frame={q.frame} marks={shownMarks(q.frame)} />}
        {q.photo && (
          <div className="film">
            <img src={`/api/evidence/${q.photo.evidence_id}`} alt="" />
          </div>
        )}
        <div className="ask-text">
          <h2>{q.text}</h2>
          <p className="soft">
            {q.extra === "alike" ? t("Looks like the one the AI had wrong", "ویسا ہی منظر جس میں اے آئی غلط تھا") : q.extra === "again" ? t("Answer again", "دوبارہ جواب دیں") : askReason(q.reason)} · {moment(at)}
            {m && (
              <>
                {" "}
                · <Way of={m} />
              </>
            )}
          </p>
        </div>
      </div>
      <div className="answers" dir="ltr">
        <button type="button" className="no" onClick={() => onAnswer("no")}>
          <X size={34} strokeWidth={3} aria-hidden />
          {t("NO", "نہیں")}
        </button>
        <button type="button" className="unsure" onClick={() => onAnswer("unsure")}>
          <CircleHelp size={24} aria-hidden />
          {t("Can't tell", "پتہ نہیں")}
        </button>
        <button type="button" className="yes" onClick={() => onAnswer("yes")}>
          <Check size={34} strokeWidth={3} aria-hidden />
          {t("YES", "ہاں")}
        </button>
      </div>
      {m && m.views.length > 1 && (
        <div className="films">
          {m.views.slice(1, 3).map((v) => (
            <MovementFilm key={v.camera_id} view={v} />
          ))}
        </div>
      )}
      <p className="small soft keys">{t("Keyboard: ← no, → yes, ↓ can't tell. On a phone: swipe the picture.", "کی بورڈ: ← نہیں، → ہاں، ↓ پتہ نہیں۔ فون پر تصویر کو سرکائیں۔")}</p>
    </>
  );
}
