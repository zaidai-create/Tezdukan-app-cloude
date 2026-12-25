/** What waits for a decision, and everything that helps to make it. */
import { CheckCheck, CircleAlert, Video } from "lucide-react";
import { useState } from "react";
import { act } from "../lib/api.ts";
import { refresh } from "../lib/data.ts";
import { addressOf, useMay } from "../lib/me.tsx";
import { A, useTitle } from "../lib/route.tsx";
import { clock, date, lasting, moment, num, rupees } from "../lib/say.ts";
import { cameraStatus } from "../lib/words.ts";
import { B, Card, Cell, Chips, Empty, Field, Head, In, L, Load, More, Note, Status } from "../ui/bits.tsx";
import { Films, type Proof } from "../ui/film.tsx";
import { type Carried, CarriedCard, Feed, type Happening, inCartons, TodoRow, type Waiting } from "../ui/rows.tsx";
import { answerMovement, Explain, type Near } from "./movement.tsx";

interface Case {
  id: string;
  kind: string;
  state: "open" | "closed";
  opened_at: string;
  closed_at: string | null;
  closed_by: string | null;
  note: string | null;
  title: string;
  text: string;
  subject: { type: string; id: string; name: string | null };
  outcome: string | null;
  choices: { code: string; label: string }[];
  links: { type: string; id: string; name: string | null }[];
  proof: Proof[];
  data: Record<string, any>;
}
export interface BillLine {
  product_id: string;
  product: string;
  invoiced_pieces: number;
  received_pieces: number;
  damaged_pieces: number;
  difference: number;
  pack_size: number;
  piece_cost_paisa: number | null;
  difference_paisa: number | null;
}
export interface LoadLine {
  product_id: string;
  product: string;
  wanted: number;
  loaded: number;
  difference: number;
  pack_size: number | null;
}
interface CasePage extends Case {
  movements: Carried[];
  events: Happening[];
  compare?: (BillLine | LoadLine)[];
  count?: { id: string; product_id: string; product: string; carton_id: string | null; carton: string | null; expected: number; counted: number | null; counted_by_name: string | null; counted_at: string | null; state: string };
  carton?: { id: string; code: string; product_name: string; seen_place: string | null; recorded_place: string | null; dispatch?: { id: string; code: string } | null };
  gaps?: { status: string; from_at: string; to_at: string | null }[];
  near?: Near;
}

export function CheckScreen() {
  useTitle("To check");
  const may = useMay();
  const [view, setView] = useState<"open" | "closed">("open");
  return (
    <div className="page slim">
      <Head title="To check" under="Points where cameras, papers and counts do not agree. Nothing here says who did something wrong." />
      {may("case.resolve") && (
        <Chips
          name="Show"
          value={view}
          onPick={setView}
          of={[
            { value: "open", label: "Open" },
            { value: "closed", label: "Settled" },
          ]}
        />
      )}
      {view === "open" ? (
        <Load<{ items: Waiting[]; questions: number }> path="/api/todo">
          {(d) =>
            d.items.length ? (
              <div className="card flush list">
                {d.items.map((x) => (
                  <TodoRow key={x.id} of={x} />
                ))}
              </div>
            ) : (
              <div className="card">
                <Empty icon={CheckCheck} title="Everything is settled">
                  <p>Cameras, papers and counts agree. New points appear here by themselves.</p>
                </Empty>
              </div>
            )
          }
        </Load>
      ) : (
        <Closed />
      )}
    </div>
  );
}

function Closed() {
  const [pages, setPages] = useState<string[]>([""]);
  return (
    <div className="card flush">
      {pages.map((before, i) => (
        <Load<Case[]> key={before} path={`/api/cases?state=closed&limit=40${before && `&before=${encodeURIComponent(before)}`}`}>
          {(rows) => (
            <>
              <div className="list">
                {rows.map((c) => (
                  <A key={c.id} to={`/check/${c.id}`}>
                    <span className="grow">
                      <b>{c.title}</b>
                      <br />
                      <span className="soft">{c.text}</span>
                      <br />
                      <span className="small">
                        {c.outcome} · {c.closed_by ?? "by itself"}, {moment(c.closed_at)}
                      </span>
                    </span>
                  </A>
                ))}
              </div>
              {i === pages.length - 1 && rows.length === 40 && <More onMore={() => setPages([...pages, rows[rows.length - 1].opened_at])} />}
              {!rows.length && i === 0 && <Empty title="Nothing was settled yet" />}
            </>
          )}
        </Load>
      ))}
    </div>
  );
}

export function CaseScreen({ id }: { id: string }) {
  useTitle("To check");
  return (
    <div className="page">
      <Load<CasePage> path={`/api/case/${id}`} lines={7}>
        {(c) => <One c={c} />}
      </Load>
    </div>
  );
}

function One({ c }: { c: CasePage }) {
  const films = c.proof.filter((p) => p.kind === "clip");
  const pictures = films.length ? films : c.proof;
  const open = c.state === "open";
  const waiting = c.movements.filter((m) => m.match_state === "unmatched" || m.match_state === "open");
  return (
    <>
      <Head to="/check" title={c.title} under={c.text} />
      {!open && (
        <Note tone="good" icon={CheckCheck}>
          <b>{c.outcome}</b> · {c.closed_by ?? "settled by itself"}, {moment(c.closed_at)}
          {c.note && <p>“{c.note}”</p>}
        </Note>
      )}
      <div className="two">
        <div className="stack wide">
          {pictures.length > 0 && <Films of={pictures} />}
          {!pictures.length && ["after_hours", "out_without_dispatch", "in_without_delivery", "opening_without_record"].includes(c.kind) && <Note icon={Video}>There is no film of this moment.</Note>}
          {c.compare && c.kind === "delivery_difference" && <BillCompare rows={c.compare as BillLine[]} />}
          {c.compare && c.subject.type === "dispatch" && <LoadCompare rows={c.compare as LoadLine[]} />}
          {c.count && <CountOf c={c.count} open={open} />}
          {c.carton && <CartonOf c={c} />}
          {c.kind === "gate_difference" && <GateNumbers d={c.data} />}
          {c.gaps && <Gaps of={c.gaps} />}
          {c.movements.length > 0 && (
            <Card title="What the cameras saw" flush>
              <div className="list">
                {c.movements.map((m) => (
                  <CarriedCard key={m.id} of={m} />
                ))}
              </div>
              {open && waiting.length > 0 && (
                <div className="card-foot row wrap">
                  <span className="soft small grow">Is nobody carrying goods in these films?</span>
                  <B small run={async () => { for (const m of waiting) await answerMovement(m.id, "no"); }} done="Saved">
                    No goods here
                  </B>
                </div>
              )}
            </Card>
          )}
        </div>
        <div className="stack wide">
          {open && c.choices.length > 0 && <Settle c={c} />}
          {open && c.near && waiting.length > 0 && <Explain movements={waiting.map((m) => m.id)} near={c.near} />}
          <Links of={c} />
          <Card title="What happened with it" flush>
            <Feed of={c.events} days />
          </Card>
        </div>
      </div>
    </>
  );
}

function Links({ of: c }: { of: CasePage }) {
  const named = c.links.filter((l) => l.name && addressOf(l.type, l.id) && l.type !== "case");
  if (!named.length) return null;
  return (
    <div className="row wrap links">
      {named.map((l) => (
        <A key={l.id} to={addressOf(l.type, l.id) ?? "/"}>
          {l.name}
        </A>
      ))}
    </div>
  );
}

/** The person says how it was. The words of the choices come from the server; none of them blames anybody. */
function Settle({ c }: { c: CasePage }) {
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState("");
  return (
    <section className="stack">
      <h2>What was it?</h2>
      <div className="choices">
        {c.choices.map((x) => (
          <button key={x.code} type="button" className="b" aria-pressed={pick === x.code} onClick={() => setPick(pick === x.code ? null : x.code)}>
            {x.label}
          </button>
        ))}
      </div>
      {pick && (
        <>
          <Field name="A note, if you like">
            <In value={note} onText={setNote} maxLength={300} />
          </Field>
          <B look="go" done="Settled" run={() => act("case_close", { case: c.id, outcome: pick, note: note.trim() || null }).then(() => refresh())}>
            Settle this
          </B>
        </>
      )}
      <p className="small soft">This only settles the question. Stock changes only through a delivery, a dispatch, a return or an approved count.</p>
    </section>
  );
}

export function BillCompare({ rows, money = true }: { rows: BillLine[]; money?: boolean }) {
  const may = useMay();
  const show = money && may("finance.view");
  const total = rows.reduce((a, r) => a + (r.difference_paisa ?? 0), 0);
  const sum = (k: "invoiced_pieces" | "received_pieces") => rows.reduce((a, r) => a + r[k], 0);
  return (
    <Card title="Bill and goods side by side" flush>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th className="r">On the bill</th>
              <th className="r">Arrived</th>
              <th className="r">Difference</th>
              {show && <th className="r">Worth</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id} className={r.difference || r.damaged_pieces ? "differs" : undefined}>
                <td>
                  <A to={`/stock/${r.product_id}`} className="link">
                    {r.product}
                  </A>
                  {r.damaged_pieces > 0 && (
                    <>
                      <br />
                      <Status tone="warn">{`${num(r.damaged_pieces)} damaged`}</Status>
                    </>
                  )}
                </td>
                <td className="r">{num(r.invoiced_pieces)}</td>
                <td className="r">{num(r.received_pieces)}</td>
                <td className="r">
                  {r.difference ? (
                    <b>
                      <L>
                        {r.difference > 0 ? "+" : "−"}
                        {num(Math.abs(r.difference))}
                      </L>
                      <br />
                      <span className="small soft">{inCartons(Math.abs(r.difference), r.pack_size || 1)}</span>
                    </b>
                  ) : (
                    "0"
                  )}
                </td>
                {show && <td className="r">{r.difference_paisa ? <L>{rupees(r.difference_paisa)}</L> : ""}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Pieces</td>
              <td className="r">{num(sum("invoiced_pieces"))}</td>
              <td className="r">{num(sum("received_pieces"))}</td>
              <td className="r">
                <L>{num(sum("received_pieces") - sum("invoiced_pieces"))}</L>
              </td>
              {show && (
                <td className="r">
                  <L>{rupees(total)}</L>
                </td>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}

export function LoadCompare({ rows }: { rows: LoadLine[] }) {
  return (
    <Card title="Approved and loaded side by side" flush>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th className="r">Approved</th>
              <th className="r">Loaded</th>
              <th className="r">Difference</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.product_id} className={r.difference ? "differs" : undefined}>
                <td>{r.product}</td>
                <td className="r">{num(r.wanted)}</td>
                <td className="r">{num(r.loaded)}</td>
                <td className="r">
                  <L>
                    <b>
                      {r.difference > 0 ? "+" : ""}
                      {num(r.difference)}
                    </b>
                  </L>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function CountOf({ c, open }: { c: NonNullable<CasePage["count"]>; open: boolean }) {
  const may = useMay();
  const [note, setNote] = useState("");
  if (c.counted == null) return null;
  const by = c.counted - c.expected;
  return (
    <section className="stack">
      <div className="label">
        <div>
          <A to={c.carton_id ? `/carton/${c.carton_id}` : `/stock/${c.product_id}`} className="link">
            <b>{c.product}</b>
          </A>{" "}
          {c.carton && <L>{c.carton}</L>}
        </div>
        <div className="cells">
          <Cell name="The record says">{num(c.expected)}</Cell>
          <Cell name="Counted" under={`${c.counted_by_name ?? ""}, ${moment(c.counted_at)}`}>
            {num(c.counted)}
          </Cell>
          <Cell name="Difference" under="pieces">
            <L>
              {by > 0 ? "+" : by < 0 ? "−" : ""}
              {num(Math.abs(by))}
            </L>
          </Cell>
        </div>
      </div>
      {open && c.state === "counted" && may("stock.adjust") && (
        <>
          <Field name="Reason, if known">
            <In value={note} onText={setNote} maxLength={300} />
          </Field>
          <div className="row wrap">
            <B look="go" run={() => act("count_decide", { count: c.id, approve: true, note: note.trim() || null }).then(() => refresh())} done="The record was corrected">
              {`Correct the record to ${num(c.counted)}`}
            </B>
            <B run={() => act("count_decide", { count: c.id, approve: false, note: note.trim() || null }).then(() => refresh())} done="The record stays">
              {`Keep ${num(c.expected)}`}
            </B>
          </div>
          <p className="small soft">Not sure? Keep the record and ask for a second count on the product's page.</p>
        </>
      )}
    </section>
  );
}

function CartonOf({ c }: { c: CasePage }) {
  const x = c.carton;
  if (!x) return null;
  return (
    <div className="label">
      <div className="cells">
        <Cell long name="Carton" to={`/carton/${x.id}`}>
          <L>{x.code}</L>
        </Cell>
        <Cell long name="Product">
          {x.product_name}
        </Cell>
      </div>
      <div className="cells">
        <Cell long name="Place on record">
          {x.recorded_place ?? "–"}
        </Cell>
        <Cell long name="Last seen by a camera">
          {x.seen_place ?? "never"}
        </Cell>
      </div>
    </div>
  );
}

export function GateNumbers({ d }: { d: Record<string, any> }) {
  return (
    <div className="label">
      <div className="cells">
        <Cell name="On record" under="cartons">
          {num(d.recorded)}
        </Cell>
        <Cell name="Seen at the gate" under="cartons">
          {num(d.seen)}
        </Cell>
        {d.usual != null && (
          <Cell name="Usually seen" under="of 100">
            {num(Math.round((d.usual as number) * 100))}
          </Cell>
        )}
      </div>
    </div>
  );
}

function Gaps({ of }: { of: NonNullable<CasePage["gaps"]> }) {
  return (
    <Card title="When this camera could not see" flush>
      <ul className="list">
        {of.map((g) => {
          const s = cameraStatus(g.status);
          return (
            <li key={g.from_at}>
              <CircleAlert size={18} aria-hidden />
              <span className="grow">
                {date(g.from_at)}, {clock(g.from_at)} – {g.to_at ? clock(g.to_at) : "now"}
              </span>
              <span className="soft small">{lasting((Date.parse(g.to_at ?? new Date().toISOString()) - Date.parse(g.from_at)) / 60_000)}</span>
              <Status tone={s.tone}>{s.text}</Status>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
