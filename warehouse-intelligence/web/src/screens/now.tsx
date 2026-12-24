import { Bell, CircleHelp, MessageCircleQuestion } from "lucide-react";
import { useMemo, useRef } from "react";
import { useData } from "../lib/data.ts";
import { useMay, useMe } from "../lib/me.tsx";
import { A, useTitle } from "../lib/route.tsx";
import { clock, dayOf, many, num, rupees, shortRupees, t } from "../lib/say.ts";
import { Card, Cell, Empty, Head, Load } from "../ui/bits.tsx";
import { Chart, type Row, type Series } from "../ui/chart.tsx";
import { LiveHall } from "../ui/live-hall.tsx";
import { type Carried, Feed, type Happening, TodoRow, type Waiting } from "../ui/rows.tsx";

interface ShortRow {
  id: string;
  code: string;
  state: string;
  cartons: number;
  pieces: number;
}
export interface Now {
  at: string;
  day: string;
  open: boolean;
  here: { id: string; name: string; started_at: string }[];
  cameras: { id: string; name: string; status: string }[];
  gate?: { recorded_in: number; recorded_out: number; seen_in: number; seen_out: number; unsure: number; unexplained: number; gate_blind_minutes: number };
  in?: ShortRow[];
  out?: ShortRow[];
  stock?: { pieces: number; low: number; value_paisa?: number; without_price: number };
  inside?: { moved: number; seen_movements: number; opened_cartons: number; taken_pieces: number };
  feed?: (Happening | Carried)[];
  pulse?: { at: string; seen_in: number; seen_out: number; seen_inside: number; records: number }[];
  todo: Waiting[];
  waiting: { todo: number; questions: number };
}

export const WAYS = (): Series[] => [
  { key: "in", name: t("In", "اندر"), colour: "var(--in)" },
  { key: "out", name: t("Out", "باہر"), colour: "var(--out)" },
  { key: "inside", name: t("Inside", "اندر ہی"), colour: "var(--third)" },
];

export function NowScreen({ onAsk, onNotices }: { onAsk: () => void; onNotices: () => void }) {
  const { site } = useMe();
  useTitle(site.name);
  return <Load<Now> path="/api/now" lines={8}>{(now) => <Loaded now={now} onAsk={onAsk} onNotices={onNotices} />}</Load>;
}

function Loaded({ now, onAsk, onNotices }: { now: Now; onAsk: () => void; onNotices: () => void }) {
  const { site } = useMe();
  const may = useMay();
  const { data: notices } = useData<{ read_at: string | null }[]>("/api/notices");
  const unread = notices?.filter((n) => !n.read_at).length ?? 0;
  const fresh = useFresh(now.feed);
  const names = now.here.map((p) => p.name).join(", ");
  return (
    <div className="page">
      <Head
        title={site.name}
        under={
          <>
            {now.open ? t("Open", "کھلا ہے") : t("Closed", "بند ہے")} · {names ? t(`At work: ${names}`, `کام پر: ${names}`) : t("Nobody has started work", "ابھی کوئی کام پر نہیں")}
          </>
        }
      >
        <button type="button" className="ask narrow-only" onClick={onAsk}>
          <MessageCircleQuestion size={20} aria-hidden /> {t("Ask the warehouse", "گودام سے پوچھیں")}
        </button>
        <button type="button" className="b icon bell" onClick={onNotices} aria-label={unread ? t(`${unread} new messages`, `${unread} نئے پیغام`) : t("Messages", "پیغام")}>
          <Bell size={20} aria-hidden />
          {unread > 0 && <span className="count">{unread}</span>}
        </button>
      </Head>

      <div className="two now">
        <div className="stack wide">
          <LiveHall feed={now.feed} />
          {may("evidence.view") && now.pulse && <Pulse of={now.pulse} />}
          {now.feed && (
            <Card later title={t("What happened", "کیا ہوا")} flush more={<A to="/search" className="link">{t("Look further back", "پرانا دیکھیں")}</A>}>
              {now.feed.length ? <Feed of={now.feed} fresh={fresh} /> : <Empty title={t("Nothing yet today", "آج ابھی کچھ نہیں ہوا")} />}
            </Card>
          )}
        </div>
        <div className="stack wide">
          {may("review.answer") && <Needs now={now} />}
          <Numbers now={now} />
        </div>
      </div>
    </div>
  );
}

/** Rows that arrived while the page was open are marked for a moment. */
function useFresh(feed: Now["feed"]) {
  const known = useRef<Set<string | number> | null>(null);
  return useMemo(() => {
    const ids = (feed ?? []).map((f) => f.id);
    const old = known.current;
    const out = new Set(old ? ids.filter((i) => !old.has(i)) : []);
    known.current = new Set([...(old ?? []), ...ids]);
    return out;
  }, [feed]);
}

function Needs({ now }: { now: Now }) {
  const { questions, todo } = now.waiting;
  const more = todo - now.todo.length;
  return (
    <section className="needs">
      {questions > 0 && (
        <A to="/review" className="needs-ask">
          <CircleHelp size={26} aria-hidden />
          <span className="grow">
            <b>{many(questions, "quick question", "quick questions", "چھوٹے سوال")}</b>
            <br />
            {t("Yes or no. Each answer teaches the cameras.", "ہاں یا نہیں۔ ہر جواب کیمروں کو سکھاتا ہے۔")}
          </span>
          <span className="yesno" aria-hidden>
            {t("YES / NO", "ہاں / نہیں")}
          </span>
        </A>
      )}
      <h2 className="needs-head">{todo ? t(`${num(todo)} things need you`, `${num(todo)} کام آپ کے منتظر ہیں`) : t("Nothing needs you now", "ابھی آپ کی ضرورت نہیں")}</h2>
      {todo > 0 && (
        <div className="list">
          {now.todo.map((x) => (
            <TodoRow key={x.id} of={x} />
          ))}
          {more > 0 && (
            <A to="/check">
              <b className="grow">{t(`${num(more)} more`, `${num(more)} مزید`)}</b>
            </A>
          )}
        </div>
      )}
    </section>
  );
}

function Numbers({ now }: { now: Now }) {
  const cartons = (rows: ShortRow[] | undefined) => (rows ?? []).reduce((a, r) => a + r.cartons, 0);
  const left = (now.out ?? []).filter((r) => r.state === "closed");
  const loading = (now.out ?? []).filter((r) => r.state !== "closed" && r.state !== "cancelled");
  return (
    <section className="stack numbers">
      <h2>{t("Today so far", "آج اب تک")}</h2>
      <div className="label">
        <div className="cells">
          {now.in && (
            <Cell name={t("Cartons in", "کارٹن آئے")} to="/in" under={many(now.in.length, "delivery", "deliveries", "ڈیلیوری")}>
              {num(cartons(now.in))}
            </Cell>
          )}
          {now.out && (
            <Cell name={t("Cartons out", "کارٹن گئے")} to="/out" under={loading.length ? t(`${num(loading.length)} more prepared`, `${num(loading.length)} مزید تیار`) : many(left.length, "dispatch", "dispatches", "روانگی")}>
              {num(cartons(left))}
            </Cell>
          )}
          {now.stock && (
            <Cell name={t("Pieces in stock", "اسٹاک میں پیس")} to="/stock">
              {num(now.stock.pieces)}
            </Cell>
          )}
          {now.stock?.value_paisa !== undefined && (
            <Cell name={t("Worth, at bill prices", "مالیت، بل کی قیمت پر")} to="/reports/money" under={now.stock.without_price ? t(`${num(now.stock.without_price)} without a price`, `${num(now.stock.without_price)} بغیر قیمت`) : undefined}>
              <span title={rupees(now.stock.value_paisa)}>{shortRupees(now.stock.value_paisa)}</span>
            </Cell>
          )}
          {now.stock && (
            <Cell name={t("Running low", "ختم ہونے والے")} to="/stock?low" under={t("products", "پروڈکٹ")}>
              {num(now.stock.low)}
            </Cell>
          )}
          {now.inside && (
            <Cell name={t("Carries seen", "اٹھانے کے مناظر")} to="/search" under={t("by the cameras", "کیمروں نے دیکھے")}>
              {num(now.inside.seen_movements)}
            </Cell>
          )}
        </div>
      </div>
    </section>
  );
}

export function pulseRows(of: NonNullable<Now["pulse"]>): Row[] {
  const busy = (p: (typeof of)[number]) => p.seen_in + p.seen_out + p.seen_inside + p.records > 0;
  const first = Math.max(0, of.findIndex(busy) - 2);
  return of.slice(first).map((p) => {
    const time = clock(p.at);
    return { key: p.at, label: `${time}, ${t("15 minutes", "15 منٹ")}`, tick: time.includes(":00") ? time.replace(":00", "") : undefined, values: { in: p.seen_in, out: p.seen_out, inside: p.seen_inside } };
  });
}

function Pulse({ of }: { of: NonNullable<Now["pulse"]> }) {
  const rows = pulseRows(of);
  if (!rows.some((r) => r.values.in + r.values.out + r.values.inside)) return null;
  return (
    <Card later title={t("Carrying seen by the cameras", "کیمروں نے اٹھاتے ہوئے دیکھا")}>
      <Chart rows={rows} series={WAYS()} name={t("Movements seen today", "آج دیکھی گئی نقل و حرکت")} head={t("From", "وقت")} unit={t("movements in 15 minutes", "15 منٹ میں")} high={130} />
    </Card>
  );
}
export const sameDay = (a: string, b: string) => dayOf(a) === dayOf(b);
