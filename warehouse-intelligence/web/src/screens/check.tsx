/** What waits for a decision, and everything that helps to make it. */
import { CheckCheck, CircleAlert, Video } from "lucide-react";
import { useState } from "react";
import { act } from "../lib/api.ts";
import { refresh } from "../lib/data.ts";
import { addressOf, useMay } from "../lib/me.tsx";
import { A, useTitle } from "../lib/route.tsx";
import { clock, date, lasting, moment, num, rupees, t } from "../lib/say.ts";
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
  useTitle(t("To check", "چیک کریں"));
  const may = useMay();
  const [view, setView] = useState<"open" | "closed">("open");
  return (
    <div className="page slim">
      <Head title={t("To check", "چیک کریں")} under={t("Points where cameras, papers and counts do not agree. Nothing here says who did something wrong.", "وہ باتیں جہاں کیمرے، کاغذ اور گنتی ایک نہیں۔ یہاں یہ نہیں لکھا کہ کسی نے کچھ غلط کیا۔")} />
      {may("case.resolve") && (
        <Chips
          name={t("Show", "دکھائیں")}
          value={view}
          onPick={setView}
          of={[
            { value: "open", label: t("Open", "کھلے") },
            { value: "closed", label: t("Settled", "طے شدہ") },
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
                <Empty icon={CheckCheck} title={t("Everything is settled", "سب کچھ طے ہے")}>
                  <p>{t("Cameras, papers and counts agree. New points appear here by themselves.", "کیمرے، کاغذ اور گنتی ایک ہیں۔ نئی باتیں خود یہاں آ جائیں گی۔")}</p>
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
                        {c.outcome} · {c.closed_by ?? t("by itself", "خود بخود")}, {moment(c.closed_at)}
                      </span>
                    </span>
                  </A>
                ))}
              </div>
              {i === pages.length - 1 && rows.length === 40 && <More onMore={() => setPages([...pages, rows[rows.length - 1].opened_at])} />}
              {!rows.length && i === 0 && <Empty title={t("Nothing was settled yet", "ابھی کچھ طے نہیں ہوا")} />}
            </>
          )}
        </Load>
      ))}
    </div>
  );
}

export function CaseScreen({ id }: { id: string }) {
  useTitle(t("To check", "چیک کریں"));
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
          <b>{c.outcome}</b> · {c.closed_by ?? t("settled by itself", "خود بخود طے ہوا")}, {moment(c.closed_at)}
          {c.note && <p>“{c.note}”</p>}
        </Note>
      )}
      <div className="two">
        <div className="stack wide">
          {pictures.length > 0 && <Films of={pictures} />}
          {!pictures.length && ["after_hours", "out_without_dispatch", "in_without_delivery", "opening_without_record"].includes(c.kind) && <Note icon={Video}>{t("There is no film of this moment.", "اس لمحے کی کوئی فلم موجود نہیں۔")}</Note>}
          {c.compare && c.kind === "delivery_difference" && <BillCompare rows={c.compare as BillLine[]} />}
          {c.compare && c.subject.type === "dispatch" && <LoadCompare rows={c.compare as LoadLine[]} />}
          {c.count && <CountOf c={c.count} open={open} />}
          {c.carton && <CartonOf c={c} />}
          {c.kind === "gate_difference" && <GateNumbers d={c.data} />}
          {c.gaps && <Gaps of={c.gaps} />}
          {c.movements.length > 0 && (
            <Card title={t("What the cameras saw", "کیمروں نے کیا دیکھا")} flush>
              <div className="list">
                {c.movements.map((m) => (
                  <CarriedCard key={m.id} of={m} />
                ))}
              </div>
              {open && waiting.length > 0 && (
                <div className="card-foot row wrap">
                  <span className="soft small grow">{t("Is nobody carrying goods in these films?", "کیا ان فلموں میں کوئی مال نہیں لے جا رہا؟")}</span>
                  <B small run={async () => { for (const m of waiting) await answerMovement(m.id, "no"); }} done={t("Saved", "محفوظ")}>
                    {t("No goods here", "یہاں مال نہیں")}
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
          <Card title={t("What happened with it", "اس پر کیا ہوا")} flush>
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
      <h2>{t("What was it?", "کیا معاملہ تھا؟")}</h2>
      <div className="choices">
        {c.choices.map((x) => (
          <button key={x.code} type="button" className="b" aria-pressed={pick === x.code} onClick={() => setPick(pick === x.code ? null : x.code)}>
            {x.label}
          </button>
        ))}
      </div>
      {pick && (
        <>
          <Field name={t("A note, if you like", "چاہیں تو کچھ لکھیں")}>
            <In value={note} onText={setNote} maxLength={300} />
          </Field>
          <B look="go" done={t("Settled", "طے ہو گیا")} run={() => act("case_close", { case: c.id, outcome: pick, note: note.trim() || null }).then(() => refresh())}>
            {t("Settle this", "طے کر دیں")}
          </B>
        </>
      )}
      <p className="small soft">{t("This only settles the question. Stock changes only through a delivery, a dispatch, a return or an approved count.", "اس سے صرف سوال طے ہوتا ہے۔ اسٹاک صرف ڈیلیوری، ڈسپیچ، واپسی یا منظور شدہ گنتی سے بدلتا ہے۔")}</p>
    </section>
  );
}

export function BillCompare({ rows, money = true }: { rows: BillLine[]; money?: boolean }) {
  const may = useMay();
  const show = money && may("finance.view");
  const total = rows.reduce((a, r) => a + (r.difference_paisa ?? 0), 0);
  const sum = (k: "invoiced_pieces" | "received_pieces") => rows.reduce((a, r) => a + r[k], 0);
  return (
    <Card title={t("Bill and goods side by side", "بل اور مال آمنے سامنے")} flush>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>{t("Product", "پروڈکٹ")}</th>
              <th className="r">{t("On the bill", "بل پر")}</th>
              <th className="r">{t("Arrived", "آیا")}</th>
              <th className="r">{t("Difference", "فرق")}</th>
              {show && <th className="r">{t("Worth", "مالیت")}</th>}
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
                      <Status tone="warn">{t(`${num(r.damaged_pieces)} damaged`, `${num(r.damaged_pieces)} خراب`)}</Status>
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
              <td>{t("Pieces", "پیس")}</td>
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
    <Card title={t("Approved and loaded side by side", "منظور شدہ اور لوڈ کیا ہوا آمنے سامنے")} flush>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>{t("Product", "پروڈکٹ")}</th>
              <th className="r">{t("Approved", "منظور")}</th>
              <th className="r">{t("Loaded", "لوڈ کیا")}</th>
              <th className="r">{t("Difference", "فرق")}</th>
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
          <Cell name={t("The record says", "ریکارڈ میں")}>{num(c.expected)}</Cell>
          <Cell name={t("Counted", "گنا گیا")} under={`${c.counted_by_name ?? ""}, ${moment(c.counted_at)}`}>
            {num(c.counted)}
          </Cell>
          <Cell name={t("Difference", "فرق")} under={t("pieces", "پیس")}>
            <L>
              {by > 0 ? "+" : by < 0 ? "−" : ""}
              {num(Math.abs(by))}
            </L>
          </Cell>
        </div>
      </div>
      {open && c.state === "counted" && may("stock.adjust") && (
        <>
          <Field name={t("Reason, if known", "وجہ، اگر معلوم ہو")}>
            <In value={note} onText={setNote} maxLength={300} />
          </Field>
          <div className="row wrap">
            <B look="go" run={() => act("count_decide", { count: c.id, approve: true, note: note.trim() || null }).then(() => refresh())} done={t("The record was corrected", "ریکارڈ درست ہو گیا")}>
              {t(`Correct the record to ${num(c.counted)}`, `ریکارڈ ${num(c.counted)} کر دیں`)}
            </B>
            <B run={() => act("count_decide", { count: c.id, approve: false, note: note.trim() || null }).then(() => refresh())} done={t("The record stays", "ریکارڈ وہی رہا")}>
              {t(`Keep ${num(c.expected)}`, `${num(c.expected)} رہنے دیں`)}
            </B>
          </div>
          <p className="small soft">{t("Not sure? Keep the record and ask for a second count on the product's page.", "یقین نہیں؟ ریکارڈ رہنے دیں اور پروڈکٹ کے صفحے سے دوبارہ گنتی کروائیں۔")}</p>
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
        <Cell long name={t("Carton", "کارٹن")} to={`/carton/${x.id}`}>
          <L>{x.code}</L>
        </Cell>
        <Cell long name={t("Product", "پروڈکٹ")}>
          {x.product_name}
        </Cell>
      </div>
      <div className="cells">
        <Cell long name={t("Place on record", "ریکارڈ میں جگہ")}>
          {x.recorded_place ?? "–"}
        </Cell>
        <Cell long name={t("Last seen by a camera", "کیمرے نے آخری بار دیکھا")}>
          {x.seen_place ?? t("never", "کبھی نہیں")}
        </Cell>
      </div>
    </div>
  );
}

export function GateNumbers({ d }: { d: Record<string, any> }) {
  return (
    <div className="label">
      <div className="cells">
        <Cell name={t("On record", "ریکارڈ میں")} under={t("cartons", "کارٹن")}>
          {num(d.recorded)}
        </Cell>
        <Cell name={t("Seen at the gate", "گیٹ پر نظر آئے")} under={t("cartons", "کارٹن")}>
          {num(d.seen)}
        </Cell>
        {d.usual != null && (
          <Cell name={t("Usually seen", "عموماً نظر آتے ہیں")} under={t("of 100", "100 میں سے")}>
            {num(Math.round((d.usual as number) * 100))}
          </Cell>
        )}
      </div>
    </div>
  );
}

function Gaps({ of }: { of: NonNullable<CasePage["gaps"]> }) {
  return (
    <Card title={t("When this camera could not see", "یہ کیمرا کب نہیں دیکھ سکا")} flush>
      <ul className="list">
        {of.map((g) => {
          const s = cameraStatus(g.status);
          return (
            <li key={g.from_at}>
              <CircleAlert size={18} aria-hidden />
              <span className="grow">
                {date(g.from_at)}, {clock(g.from_at)} – {g.to_at ? clock(g.to_at) : t("now", "اب تک")}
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
