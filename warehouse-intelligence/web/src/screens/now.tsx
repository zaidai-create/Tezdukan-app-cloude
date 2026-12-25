/** The first screen: the live picture, what just happened, and what waits for the owner. */
import { ArrowDownLeft, ArrowUpRight, Boxes, Camera, CameraOff, Check, CircleAlert, CircleHelp, Hourglass, LogIn, LogOut, Maximize, Plus, TriangleAlert, Wallet, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../lib/data.ts";
import { useMay, useMe } from "../lib/me.tsx";
import { A, useTitle } from "../lib/route.tsx";
import { clock, clockSeconds, many, num, rupees, shortRupees } from "../lib/say.ts";
import { B, BA, Card, Empty, Load, Tile } from "../ui/bits.tsx";
import { Chart, type Row, type Series } from "../ui/chart.tsx";
import { type EyeCamera, type Glance, LiveEye, useLooks } from "../ui/eye-view.tsx";
import { MovementFilm } from "../ui/film.tsx";
import { type Carried, Feed, type Happening, TodoRow, type Waiting } from "../ui/rows.tsx";
import { ConnectWays } from "./cameras.tsx";
import { answerMovement, Explain, type MovementPage } from "./movement.tsx";
import { InNow, OutNow, RunningOut } from "./quick.tsx";

export interface ShortRow {
  id: string;
  code: string;
  state: string;
  cartons: number;
  pieces: number;
  customer?: string | null;
  supplier?: string | null;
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
  { key: "in", name: "In", colour: "var(--in)" },
  { key: "out", name: "Out", colour: "var(--out)" },
  { key: "inside", name: "Inside", colour: "var(--third)" },
];

export function NowScreen() {
  const { site } = useMe();
  useTitle(site.name);
  return (
    <div className="page">
      <Load<Now> path="/api/now" lines={8}>
        {(now) => <Loaded now={now} />}
      </Load>
    </div>
  );
}

function Loaded({ now }: { now: Now }) {
  const may = useMay();
  const fresh = useFresh(now.feed);
  const [quick, setQuick] = useState<"in" | "out" | null>(null);
  const looks = may("evidence.view");
  const { data: cameras } = useData<EyeCamera[]>(looks ? "/api/cameras" : null);
  const running = (now.out ?? []).filter((o) => o.state === "authorised" || o.state === "loading");
  const latest = now.feed?.find((f): f is Carried => f.type === "movement" && (f as Carried).direction !== "inside" && !["no", "auto_no"].includes((f as Carried).verdict));
  if (looks && cameras && !cameras.length)
    return (
      <>
        <header className="page-head">
          <div>
            <h1>Give your godown its first eye</h1>
            <p>Choose what you have at hand. In a minute you see what the system sees.</p>
          </div>
        </header>
        <ConnectWays />
      </>
    );
  return (
    <div className="two now">
      <div className="stack wide">
        {looks && (cameras ? <Live of={cameras.filter((c) => c.enabled !== false)} now={now} /> : <div className="live" aria-busy="true" />)}
        {(may("dispatch.create") || may("receiving.count")) && (
          <div className="row wrap quick">
            {may("dispatch.create") && (
              <B look="go" icon={ArrowUpRight} run={() => setQuick("out")}>
                <span>
                  <span className="wide-only">Goods are going</span> <span className="narrow-only">Goods</span> out
                </span>
              </B>
            )}
            {may("receiving.count") && (
              <B icon={ArrowDownLeft} run={() => setQuick("in")}>
                <span>
                  <span className="wide-only">Goods are arriving</span>
                  <span className="narrow-only">Goods in</span>
                </span>
              </B>
            )}
            {may("camera.manage") && (
              <span className="wide-only">
                <BA to="/cameras/new" look="quiet" icon={Plus}>
                  Add a camera
                </BA>
              </span>
            )}
          </div>
        )}
        {running.slice(0, 2).map((r) => (
          <RunningOut key={r.id} id={r.id} />
        ))}
        <Numbers now={now} />
        {looks && now.pulse && <Pulse of={now.pulse} />}
        {now.feed && (
          <Card
            later
            title="What happened"
            flush
            more={
              <A to="/search" className="link small">
                Look further back
              </A>
            }
          >
            {now.feed.length ? <Feed of={now.feed.slice(0, 14)} fresh={fresh} /> : <Empty title="Nothing yet today">As soon as somebody carries goods past a camera, it stands here.</Empty>}
          </Card>
        )}
      </div>
      <div className="stack wide">
        {latest && <Just key={latest.id} id={latest.id} />}
        {may("review.answer") && <Needs now={now} />}
      </div>
      {quick === "out" && <OutNow onClose={() => setQuick(null)} />}
      {quick === "in" && <InNow onClose={() => setQuick(null)} />}
    </div>
  );
}

/** The large picture. With several cameras the others wait as small buttons. */
function Live({ of: cameras, now }: { of: EyeCamera[]; now: Now }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [glance, setGlance] = useState<Glance>({ people: 0, cartons: 0, live: false });
  const box = useRef<HTMLDivElement>(null);
  const camera = cameras.find((c) => c.id === chosen) ?? cameras.find((c) => c.is_gate && c.status === "ok") ?? cameras.find((c) => c.status === "ok") ?? cameras[0];
  const looks = useLooks(camera ? [camera.id] : [], 12);
  const gate = now.gate;
  const seen = useRef({ in: gate?.seen_in ?? 0, out: gate?.seen_out ?? 0 });
  const jump = { in: (gate?.seen_in ?? 0) > seen.current.in, out: (gate?.seen_out ?? 0) > seen.current.out };
  useEffect(() => {
    seen.current = { in: gate?.seen_in ?? 0, out: gate?.seen_out ?? 0 };
  }, [gate?.seen_in, gate?.seen_out]);
  if (!camera) return null;
  return (
    <div ref={box}>
      <LiveEye key={camera.id} of={camera} looks={looks} onGlance={setGlance}>
        <div className="live-top">
          <span className="pane">
            <span className={`live-dot${glance.live ? "" : " off"}`}>
              <i aria-hidden /> {camera.name}
            </span>
          </span>
          <span className="grow" />
          {cameras.length > 1 && (
            <label className="pane wide-only">
              <Camera size={16} aria-hidden />
              <select value={camera.id} onChange={(e) => setChosen(e.target.value)} aria-label="Which camera" style={{ background: "none", border: 0, outline: 0, color: "inherit" }}>
                {cameras.map((c) => (
                  <option key={c.id} value={c.id} style={{ color: "#111" }}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="pane" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void box.current?.firstElementChild?.requestFullscreen?.())} aria-label="Full screen">
            <Maximize size={16} aria-hidden />
          </button>
        </div>
        <div className="live-foot">
          {gate && (
            <div className="gates">
              <span key={`i${gate.seen_in}`} className={`gate-count${jump.in ? " jump" : ""}`}>
                <b>{num(gate.seen_in)}</b>
                <span>
                  <ArrowDownLeft size={14} aria-hidden /> In today
                </span>
              </span>
              <span key={`o${gate.seen_out}`} className={`gate-count${jump.out ? " jump" : ""}`}>
                <b>{num(gate.seen_out)}</b>
                <span>
                  <ArrowUpRight size={14} aria-hidden /> Out today
                </span>
              </span>
            </div>
          )}
          <span className="grow" />
          {glance.live && (
            <span className="pane wide-only">
              {many(glance.people, "person", "people")} · {many(glance.cartons, "carton", "cartons")} in view
            </span>
          )}
        </div>
      </LiveEye>
      {cameras.length > 1 && (
        <div className="narrow-only" style={{ marginTop: 10 }}>
          <div className="chips" role="group" aria-label="Which camera">
            {cameras.map((c) => (
              <button key={c.id} type="button" className="chip" aria-pressed={c.id === camera.id} onClick={() => setChosen(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** The last time goods went through the door: the film, what it was compared with, and the question. */
function Just({ id }: { id: string }) {
  const may = useMay();
  const { data: m } = useData<MovementPage>(`/api/movement/${id}`);
  const [explain, setExplain] = useState(false);
  if (!m) return null;
  const out = m.direction === "out";
  const view = m.views[0];
  const settled = m.verdict === "yes" || m.verdict === "no";
  const alone = m.verdict === "auto_yes";
  const loose = m.match_state === "unmatched" && m.verdict !== "no";
  const sure = Math.round(m.score * 100);
  return (
    <section className="card just flush">
      {view && <MovementFilm view={view} />}
      <div className="just-body">
        <div>
          <h3>
            {many(m.cartons, "carton", "cartons")} went {out ? "out" : "in"}
          </h3>
          <p className="small soft">
            {clockSeconds(m.at)}
            {m.person && ` · ${m.person}`}
          </p>
        </div>
        <ul className="steps">
          <li className={m.match_state === "matched" || m.match_state === "explained" ? "" : loose ? "warn" : "plain"}>
            {loose ? <CircleAlert aria-hidden /> : m.match_state === "open" ? <Hourglass aria-hidden /> : <Check aria-hidden />}
            <span>
              {m.match ? (
                <>
                  Fits the approved record{" "}
                  <A to={`/${m.match_type === "receiving" ? "in" : "out"}/${m.match.id}`} className="link code">
                    {m.match.code}
                  </A>
                </>
              ) : loose ? (
                out ? "No dispatch was approved for this" : "No delivery is open for this"
              ) : m.match_state === "open" ? (
                "Being compared with the records"
              ) : (
                "Written down as explained"
              )}
            </span>
          </li>
          <li className={settled || alone ? "" : "warn"}>
            {settled || alone ? <Check aria-hidden /> : <CircleHelp aria-hidden />}
            <span>{m.verdict === "yes" ? "A person confirmed: goods were carried" : m.verdict === "no" ? "A person said: no goods" : alone ? `The camera is sure: ${sure} of 100` : `The camera gives it ${sure} of 100. Was somebody really carrying goods?`}</span>
          </li>
        </ul>
        {may("review.answer") && !settled && !alone && (
          <div className="answers short">
            <button type="button" className="no" onClick={() => void answerMovement(m.id, "no")}>
              <X size={19} aria-hidden /> No
            </button>
            <button type="button" className="unsure" onClick={() => void answerMovement(m.id, "unsure")}>
              Can't tell
            </button>
            <button type="button" className="yes" onClick={() => void answerMovement(m.id, "yes")}>
              <Check size={19} aria-hidden /> Yes
            </button>
          </div>
        )}
        {loose && may("case.resolve") && m.near && !explain && (
          <B wide run={() => setExplain(true)}>
            It was allowed: connect the record
          </B>
        )}
        {explain && m.near && <Explain movements={[m.id]} near={m.near} />}
        <div className="row wrap">
          <A to={`/movement/${m.id}`} className="link small grow">
            Everything about this moment
          </A>
          {may("review.answer") && alone && (
            <button type="button" className="link small" onClick={() => void answerMovement(m.id, "no")}>
              That is wrong
            </button>
          )}
        </div>
      </div>
    </section>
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
  const shown = now.todo.slice(0, 5);
  const more = todo - shown.length;
  return (
    <section className="needs">
      {questions > 0 && (
        <A to="/review" className="needs-ask">
          <CircleHelp size={26} aria-hidden />
          <span className="grow">
            <b>{many(questions, "quick question", "quick questions")}</b>
            <br />
            Each answer teaches the cameras
          </span>
          <span className="yesno" aria-hidden>
            Yes / No
          </span>
        </A>
      )}
      <h2 className="needs-head">{todo ? (todo === 1 ? "One thing needs you" : `${num(todo)} things need you`) : "Nothing needs you now"}</h2>
      {todo > 0 && (
        <div className="list">
          {shown.map((x) => (
            <TodoRow key={x.id} of={x} />
          ))}
          {more > 0 && (
            <A to="/check">
              <b className="grow link">See {num(more)} more</b>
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
  const waiting = (now.in ?? []).filter((r) => r.state !== "verified").length;
  return (
    <section className="tiles numbers">
      {now.in && (
        <Tile name="Received today" icon={LogIn} tone="in" to="/in" under={`${many(now.in.length, "delivery", "deliveries")}${waiting ? `, ${num(waiting)} to approve` : ""}`}>
          {num(cartons(now.in))}
        </Tile>
      )}
      {now.out && (
        <Tile name="Dispatched today" icon={LogOut} tone="out" to="/out" under={many(left.length, "dispatch", "dispatches")}>
          {num(cartons(left))}
        </Tile>
      )}
      {now.stock && (
        <Tile name="Pieces in stock" icon={Boxes} to="/stock" under={now.stock.low ? `${many(now.stock.low, "product", "products")} running low` : "Nothing is running low"}>
          {num(now.stock.pieces)}
        </Tile>
      )}
      {now.stock?.value_paisa !== undefined ? (
        <Tile name="Worth at bill prices" icon={Wallet} to="/reports" under={<span title={rupees(now.stock.value_paisa)}>{now.stock.without_price ? `${num(now.stock.without_price)} without a price` : "From your supplier bills"}</span>}>
          <Big money={shortRupees(now.stock.value_paisa)} />
        </Tile>
      ) : (
        now.gate && (
          <Tile name="Without a record" icon={now.gate.unexplained ? TriangleAlert : CameraOff} tone={now.gate.unexplained ? "warn" : undefined}>
            {num(now.gate.unexplained)}
          </Tile>
        )
      )}
    </section>
  );
}

/** "Rs 37.5 lakh": the number large, its unit small. */
const Big = ({ money }: { money: string }) => {
  const m = /^(.*\d)(\s\D+)$/.exec(money);
  return m ? (
    <>
      {m[1]}
      <small>{m[2]}</small>
    </>
  ) : (
    money
  );
};

export function pulseRows(of: NonNullable<Now["pulse"]>): Row[] {
  const busy = (p: (typeof of)[number]) => p.seen_in + p.seen_out + p.seen_inside + p.records > 0;
  const first = Math.max(0, of.findIndex(busy) - 2);
  return of.slice(first).map((p) => {
    const time = clock(p.at);
    return { key: p.at, label: `${time}, 15 minutes`, tick: time.includes(":00") ? time.replace(":00", "") : undefined, values: { in: p.seen_in, out: p.seen_out, inside: p.seen_inside } };
  });
}

function Pulse({ of }: { of: NonNullable<Now["pulse"]> }) {
  const rows = pulseRows(of);
  if (!rows.some((r) => r.values.in + r.values.out + r.values.inside)) return null;
  return (
    <Card later title="Carrying seen by the cameras">
      <Chart rows={rows} series={WAYS()} name="Movements seen today" head="From" unit="movements in 15 minutes" high={130} />
    </Card>
  );
}
