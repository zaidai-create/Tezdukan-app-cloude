/** People, suppliers, reports and the state of the system. */
import { ArrowDownLeft, ArrowUpRight, Banknote, Camera, ChevronLeft, ChevronRight, Cloud, Copy, Cpu, Download, FileText, HardDrive, KeyRound, MemoryStick, MessageCircle, Scale, TriangleAlert, UserPlus, Users, Wallet } from "lucide-react";
import { useState } from "react";
import { act, put } from "../lib/api.ts";
import { refresh } from "../lib/data.ts";
import { dayPath, useMay, useMe } from "../lib/me.tsx";
import { A, go, useTitle } from "../lib/route.tsx";
import { ago, date, lasting, many, moment, num, phone, rupees, shortRupees, today } from "../lib/say.ts";
import { billStatus, deliveryState, dispatchState, paySort, roleName } from "../lib/words.ts";
import { B, BA, Card, Empty, Field, Head, In, Load, MoneyIn, Pick, say, Sheet, Status, Switch, Tile } from "../ui/bits.tsx";
import { Chart } from "../ui/chart.tsx";
import { Feed, type Happening } from "../ui/rows.tsx";
import { initials } from "./door.tsx";

// --- people ---------------------------------------------------------------------------------------------------------

interface PersonRow {
  id: string;
  name: string;
  role: string;
  minutes: number | null;
  here: boolean;
  records: number;
  scanned: number;
  loaded: number;
  received: number;
  counted: number;
  approved: number;
  answered: number;
  phone?: string | null;
  badge_tag?: number | null;
  active?: boolean;
}
const work = (p: PersonRow) =>
  [
    [p.received, "received"],
    [p.loaded, "loaded"],
    [p.scanned, "scanned"],
    [p.counted, "counted"],
    [p.approved, "approved"],
    [p.answered, "answered"],
  ]
    .filter(([n]) => n)
    .map(([n, what]) => `${num(n as number)} ${what}`)
    .join(" · ");

export function PeopleScreen() {
  useTitle("People");
  const may = useMay();
  const [adding, setAdding] = useState(false);
  return (
    <div className="page">
      <Head title="People" under="What each person wrote down. The cameras know nobody by face.">
        {may("people.manage") && (
          <B look="go" icon={UserPlus} run={() => setAdding(true)}>
            Add a person
          </B>
        )}
      </Head>
      <Load<{ people: PersonRow[] }> path="/api/people">
        {(d) => (
          <div className="card flush list">
            {d.people.length ? (
              d.people.map((p) => (
                <A key={p.id} to={`/people/${p.id}`}>
                  <span className="face pale-face">{initials(p.name)}</span>
                  <span className="grow">
                    <b>{p.name}</b> <span className="small soft">{roleName(p.role)}</span>
                    <br />
                    <span className="small soft">{work(p) || "Nothing written down today"}</span>
                  </span>
                  {p.here ? <Status tone="good">Here</Status> : p.minutes ? <span className="soft n">{lasting(p.minutes)}</span> : null}
                </A>
              ))
            ) : (
              <Empty title="Only you so far" icon={Users}>
                <p>Add the people who count and load. Each gets an own PIN, so that the book knows who wrote what.</p>
              </Empty>
            )}
          </div>
        )}
      </Load>
      {adding && <PersonSheet onClose={() => setAdding(false)} />}
    </div>
  );
}

function PersonSheet({ of: p, onClose }: { of?: PersonRow; onClose: () => void }) {
  const [v, setV] = useState({ name: p?.name ?? "", role: p?.role ?? "worker", phone: p?.phone ? phone(p.phone) : "", pin: "", active: p?.active ?? true });
  const least = v.role === "worker" || v.role === "viewer" ? 4 : 6;
  return (
    <Sheet title={p ? p.name : "Add a person"} onClose={onClose}>
      <Field name="Name">
        <In value={v.name} onText={(name) => setV({ ...v, name })} autoFocus />
      </Field>
      <Field name="May do">
        <Pick
          value={v.role}
          onPick={(role) => setV({ ...v, role })}
          of={[
            { value: "worker", label: "Worker: counts, loads, scans" },
            { value: "supervisor", label: "Supervisor: also approves deliveries, checks bills" },
            { value: "viewer", label: "Viewer: only looks at the stock" },
            { value: "owner", label: "Owner: everything" },
          ]}
        />
      </Field>
      <Field name="Phone" hint="For WhatsApp messages, if you use them">
        <In value={v.phone} onText={(s) => setV({ ...v, phone: s })} inputMode="tel" placeholder="0300 1234567" />
      </Field>
      <Field name={p ? "New PIN" : "PIN"} hint={p ? "Leave empty to keep the old one" : `At least ${least} digits`}>
        <In value={v.pin} onText={(s) => setV({ ...v, pin: s.replace(/\D/g, "") })} inputMode="numeric" type="password" />
      </Field>
      {p && (
        <Switch on={v.active} onSwitch={(active) => setV({ ...v, active })}>
          Works here
        </Switch>
      )}
      <B
        look="go"
        wide
        disabled={!v.name.trim() || (!p && v.pin.length < least)}
        done="Saved"
        run={async () => {
          await act("person_save", { id: p?.id, name: v.name.trim(), role: v.role, phone: v.phone.trim() || null, language: "en", badge: p?.badge_tag ?? null, active: v.active, pin: v.pin || null });
          refresh();
          onClose();
        }}
      >
        Save
      </B>
    </Sheet>
  );
}

interface PersonPage extends PersonRow {
  created_at: string;
  devices: { id: string; device: string; last_seen_at: string; open: boolean }[];
  month: PersonRow;
  events: Happening[];
}
export function PersonScreen({ id }: { id: string }) {
  const may = useMay();
  const [edit, setEdit] = useState(false);
  return (
    <div className="page">
      <Load<PersonPage> path={`/api/person/${id}`}>
        {(p) => (
          <>
            <Head to="/people" title={p.name} under={[roleName(p.role), p.phone && phone(p.phone), `since ${date(p.created_at)}`].filter(Boolean).join(" · ")}>
              {may("people.manage") && <B run={() => setEdit(true)}>Change</B>}
            </Head>
            <section className="tiles">
              <Tile name="Records in 30 days">{num(p.month.records)}</Tile>
              <Tile name="Loaded">{num(p.month.loaded)}</Tile>
              <Tile name="Received">{num(p.month.received)}</Tile>
              <Tile name="Questions answered">{num(p.month.answered)}</Tile>
            </section>
            <Card title="What was written down" flush>
              <Feed of={p.events} days />
            </Card>
            {edit && <PersonSheet of={p} onClose={() => setEdit(false)} />}
          </>
        )}
      </Load>
    </div>
  );
}

// --- suppliers --------------------------------------------------------------------------------------------------------

interface SupplierRow {
  id: string;
  name: string;
  phone: string | null;
  last_bill: string | null;
  /** The rest only for people who may see money. */
  bills?: number;
  billed_paisa?: number;
  paid_paisa?: number;
  claim_paisa?: number;
  owed_paisa?: number;
}
export function SuppliersScreen() {
  useTitle("Suppliers");
  const money = useMay()("finance.view");
  const all = (rows: SupplierRow[], of: "owed_paisa" | "claim_paisa") => rows.reduce((a, r) => a + (r[of] ?? 0), 0);
  return (
    <div className="page">
      <Head title="Suppliers" under={money ? "What you bought, paid and still owe, from your checked bills" : "Who brings the goods"} />
      <Load<SupplierRow[]> path="/api/suppliers">
        {(rows) => (
          <>
            {money && (
              <section className="tiles">
                <Tile name="You owe" icon={Wallet} tone="out">
                  <span title={rupees(all(rows, "owed_paisa"))}>{shortRupees(all(rows, "owed_paisa"))}</span>
                </Tile>
                <Tile name="Short or damaged goods" icon={Scale} tone="warn" under="you can ask it back">
                  <span title={rupees(all(rows, "claim_paisa"))}>{shortRupees(all(rows, "claim_paisa"))}</span>
                </Tile>
              </section>
            )}
            <div className="card flush list">
              {rows.length ? (
                rows.map((r) => (
                  <A key={r.id} to={`/suppliers/${r.id}`}>
                    <span className="goods-sign" aria-hidden>
                      {initials(r.name)}
                    </span>
                    <span className="grow">
                      <b>{r.name}</b>
                      <br />
                      <span className="small soft">
                        {[r.bills !== undefined && many(r.bills, "bill", "bills"), r.last_bill ? `last bill ${ago(r.last_bill)}` : "no bill yet", !!r.claim_paisa && `${rupees(r.claim_paisa)} to ask back`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {r.owed_paisa !== undefined && (
                      <span className="r">
                        <b className="n">{rupees(r.owed_paisa)}</b>
                        <br />
                        <span className="small soft">owed</span>
                      </span>
                    )}
                  </A>
                ))
              ) : (
                <Empty title="No suppliers yet" icon={Banknote}>
                  <p>They appear with their first bill.</p>
                </Empty>
              )}
            </div>
          </>
        )}
      </Load>
    </div>
  );
}

interface SupplierPage extends SupplierRow {
  /** Only for people who may see money. */
  account?: { billed_paisa: number; paid_paisa: number; claim_paisa: number; owed_paisa: number };
  products: { id: string; product: string; pieces: number; bills: number; last: string; piece_cost_paisa: number | null; before_paisa: number | null }[];
  payments?: { id: string; amount_paisa: number; paid_on: string; method: string; invoice: string | null; by: string | null; undone: boolean; reverses: string | null }[];
}
type SupplierWhole = Omit<SupplierPage, "bills"> & { bills: { id: string; number: string | null; code: string; invoice_date: string; total_paisa: number; status: string }[] };
export function SupplierScreen({ id }: { id: string }) {
  const may = useMay();
  const [pay, setPay] = useState(false);
  return (
    <div className="page">
      <Load<SupplierWhole> path={`/api/supplier/${id}`}>
        {(s) => (
          <>
            <Head to="/suppliers" title={s.name} under={s.phone ? phone(s.phone) : undefined}>
              {may("payment.record") && (
                <B look="go" icon={Banknote} run={() => setPay(true)}>
                  Write down a payment
                </B>
              )}
            </Head>
            {s.account && (
              <section className="tiles">
                <Tile name="You owe" icon={Wallet} tone="out" under={rupees(s.account.owed_paisa)}>
                  {shortRupees(s.account.owed_paisa)}
                </Tile>
                <Tile name="Bought" under={rupees(s.account.billed_paisa)}>{shortRupees(s.account.billed_paisa)}</Tile>
                <Tile name="Paid" under={rupees(s.account.paid_paisa)}>{shortRupees(s.account.paid_paisa)}</Tile>
                <Tile name="To ask back" tone={s.account.claim_paisa ? "warn" : undefined}>
                  {shortRupees(s.account.claim_paisa)}
                </Tile>
              </section>
            )}
            <div className="two">
              <div className="stack wide">
                <Card title="Bills" flush>
                  <div className="list">
                    {s.bills.map((b) => {
                      const w = billStatus(b.status);
                      return (
                        <A key={b.id} to={`/bills/${b.id}`}>
                          <span className="grow">
                            <b>{b.number ? `Bill ${b.number}` : b.code}</b>
                            <span className="row wrap small soft">
                              {date(b.invoice_date)}
                              <Status tone={w.tone} icon={w.icon}>
                                {w.text}
                              </Status>
                            </span>
                          </span>
                          <b className="n">{rupees(b.total_paisa)}</b>
                        </A>
                      );
                    })}
                  </div>
                </Card>
                {!!s.payments?.length && (
                  <Card title="Payments" flush>
                    <ul className="list">
                      {s.payments.map((p) => (
                        <li key={p.id}>
                          <span className="grow">
                            {date(p.paid_on)} · {paySort(p.method)}
                            <br />
                            <span className="small soft">{[p.invoice && `bill ${p.invoice}`, p.by, p.undone && "taken back"].filter(Boolean).join(" · ")}</span>
                          </span>
                          <b className="n">{rupees(p.amount_paisa)}</b>
                        </li>
                      ))}
                    </ul>
                  </Card>
                )}
              </div>
              <Card title="What you buy here" flush>
                <ul className="list">
                  {s.products.map((p) => (
                    <li key={p.id}>
                      <span className="grow">
                        <A to={`/stock/${p.id}`} className="link">
                          {p.product}
                        </A>
                        <br />
                        <span className="small soft">{many(p.pieces, "piece", "pieces")}</span>
                      </span>
                      <span className="r">
                        <b className="n">{rupees(p.piece_cost_paisa)}</b>
                        <br />
                        <span className="small soft">{p.before_paisa != null && p.piece_cost_paisa != null && p.before_paisa !== p.piece_cost_paisa ? `was ${rupees(p.before_paisa)}` : "a piece"}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
            {pay && s.account && <PaySheet supplier={s.id} owed={s.account.owed_paisa} onClose={() => setPay(false)} />}
          </>
        )}
      </Load>
    </div>
  );
}

function PaySheet({ supplier, owed, onClose }: { supplier: string; owed: number; onClose: () => void }) {
  const [v, setV] = useState<{ amount: number | null; method: string; reference: string }>({ amount: owed > 0 ? owed : null, method: "cash", reference: "" });
  return (
    <Sheet title="Write down a payment" onClose={onClose}>
      <Field name="How much?">
        <MoneyIn value={v.amount} onPaisa={(amount) => setV({ ...v, amount })} />
      </Field>
      <Field name="How?">
        <Pick value={v.method} onPick={(method) => setV({ ...v, method })} of={["cash", "bank", "cheque", "easypaisa", "jazzcash", "other"].map((m) => ({ value: m, label: paySort(m) }))} />
      </Field>
      <Field name="Number of the cheque or transfer">
        <In value={v.reference} onText={(reference) => setV({ ...v, reference })} />
      </Field>
      <B look="go" wide disabled={!v.amount} done="Written down" run={() => act("payment_record", { supplier, amount: v.amount, method: v.method, reference: v.reference.trim() || null }).then(() => (refresh(), onClose()))}>
        Save
      </B>
    </Sheet>
  );
}

// --- reports ----------------------------------------------------------------------------------------------------------

interface Day {
  day: string;
  gate: { recorded_in: number; recorded_out: number; seen_in: number; seen_out: number; unsure: number; unexplained: number; gate_blind_minutes: number };
  deliveries: { id: string; code: string; state: string; supplier: string | null; cartons: number; differences: number }[];
  dispatches: { id: string; code: string; state: string; customer: string | null; cartons: number }[];
  bills: { id: string; number: string | null; code: string; supplier: string | null; total_paisa: number; status: string }[];
  blind: { id: string; name: string; minutes: number }[];
  stock: { pieces: number; value_paisa?: number };
  after_hours: number;
  cases: { opened: number; closed: number; open: number };
  questions: { answered: number; waiting: number };
  seal: { id: number; at: string; short: string } | null;
  lines: string[];
}
const shift = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};

export function DayScreen({ day }: { day?: string }) {
  const may = useMay();
  const on = day ?? today();
  useTitle(`Report ${date(on)}`);
  return (
    <div className="page">
      <Head title={on === today() ? "Today" : date(on)} under="Written by the system from the records and the cameras">
        <B icon={ChevronLeft} aria-label="The day before" run={() => go(dayPath(shift(on, -1)))} />
        <B icon={ChevronRight} aria-label="The day after" disabled={on >= today()} run={() => go(dayPath(shift(on, 1)))} />
        <BA to={`/search?q=${on}`} look="quiet">
          Every moment of it
        </BA>
      </Head>
      <Load<Day> path={`/api/reports/day/${on}`} lines={8} keep>
        {(d) => (
          <>
            <section className="tiles">
              <Tile name="Came in" icon={ArrowDownLeft} tone="in" under={`camera saw ${num(d.gate.seen_in)}`}>
                {num(d.gate.recorded_in)}
              </Tile>
              <Tile name="Went out" icon={ArrowUpRight} tone="out" under={`camera saw ${num(d.gate.seen_out)}`}>
                {num(d.gate.recorded_out)}
              </Tile>
              <Tile name="Without a record" icon={TriangleAlert} tone={d.gate.unexplained ? "warn" : undefined} under={d.gate.unsure ? `${num(d.gate.unsure)} not clear` : undefined}>
                {num(d.gate.unexplained)}
              </Tile>
              <Tile name="Pieces in stock" under={d.stock.value_paisa != null ? shortRupees(d.stock.value_paisa) : undefined}>
                {num(d.stock.pieces)}
              </Tile>
            </section>
            <div className="two">
              <div className="stack wide">
                {d.lines.length > 0 && (
                  <Card title="In short">
                    <ul className="stack tight">
                      {d.lines.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  </Card>
                )}
                {may("evidence.view") && <Flow />}
                <Rows title="Deliveries" of={d.deliveries.map((x) => ({ to: `/in/${x.id}`, name: x.supplier ?? "Supplier not named", under: x.code, right: many(x.cartons, "carton", "cartons"), state: deliveryState(x.state) }))} />
                <Rows title="Dispatches" of={d.dispatches.map((x) => ({ to: `/out/${x.id}`, name: x.customer ?? "Customer not named", under: x.code, right: many(x.cartons, "carton", "cartons"), state: dispatchState(x.state) }))} />
                <Rows title="Bills" of={d.bills.map((x) => ({ to: `/bills/${x.id}`, name: x.supplier ?? "Supplier not read", under: x.number ? `Bill ${x.number}` : x.code, right: rupees(x.total_paisa), state: billStatus(x.status) }))} />
              </div>
              <div className="stack wide">
                <Card title="To look at">
                  <ul className="stack tight">
                    <li>
                      <A to="/check" className="link">
                        {many(d.cases.open, "matter is", "matters are")} open
                      </A>
                      , {num(d.cases.closed)} closed
                    </li>
                    <li>{many(d.questions.answered, "question", "questions")} answered</li>
                    {d.after_hours > 0 && <li>{many(d.after_hours, "visit", "visits")} outside working hours</li>}
                    {d.blind.map((b) => (
                      <li key={b.id}>
                        {b.name} could not see for {lasting(b.minutes)}
                      </li>
                    ))}
                  </ul>
                </Card>
                {may("finance.view") && <Money />}
                {d.seal && (
                  <div className="card seal">
                    <KeyRound size={18} aria-hidden />
                    <span>
                      <b className="code">{d.seal.short}</b>
                      <br />
                      <span className="small soft">The seal of the book, {moment(d.seal.at)}. If anybody changed an old record, it would not fit any more.</span>
                    </span>
                  </div>
                )}
                <Downloads />
              </div>
            </div>
          </>
        )}
      </Load>
    </div>
  );
}

const Rows = ({ title, of }: { title: string; of: { to: string; name: string; under: string; right: string; state: ReturnType<typeof billStatus> }[] }) =>
  of.length > 0 && (
    <Card title={title} flush>
      <div className="list">
        {of.map((r) => (
          <A key={r.to} to={r.to}>
            <span className="grow">
              <b>{r.name}</b>
              <br />
              <span className="small soft">{r.under}</span>
            </span>
            <span className="wide-only">
              <Status tone={r.state.tone} icon={r.state.icon}>
                {r.state.text}
              </Status>
            </span>
            <b className="n">{r.right}</b>
          </A>
        ))}
      </div>
    </Card>
  );

function Flow() {
  return (
    <Load<{ day: string; pieces_in: number; pieces_out: number }[]> path="/api/reports/flow" lines={3}>
      {(rows) =>
        rows.some((r) => r.pieces_in + r.pieces_out) ? (
          <Card title="Pieces in and out, 30 days">
            <Chart
              rows={rows.map((r, i) => ({ key: r.day, label: date(r.day), tick: i % 7 === 0 ? date(r.day).slice(0, 5) : undefined, values: { in: r.pieces_in, out: r.pieces_out } }))}
              series={[
                { key: "in", name: "In", colour: "var(--in)" },
                { key: "out", name: "Out", colour: "var(--out)" },
              ]}
              form="side"
              name="Pieces in and out by day"
              head="Day"
              unit="pieces"
              high={170}
            />
          </Card>
        ) : null
      }
    </Load>
  );
}

function Money() {
  return (
    <Load<{ from: string; billed_paisa: number; paid_paisa: number; owed_paisa: number; claim_paisa: number }> path="/api/reports/money" lines={3}>
      {(m) => (
        <Card title="Money this month">
          <ul className="stack tight">
            {(
              [
                ["Bought", m.billed_paisa],
                ["Paid", m.paid_paisa],
                ["Still owed", m.owed_paisa],
                ["To ask back from suppliers", m.claim_paisa],
              ] as const
            ).map(([name, v]) => (
              <li key={name} className="row">
                <span className="grow soft">{name}</span>
                <b className="n">{rupees(v)}</b>
              </li>
            ))}
          </ul>
          <p style={{ marginTop: 12 }}>
            <A to="/suppliers" className="link small">
              By supplier
            </A>
          </p>
        </Card>
      )}
    </Load>
  );
}

const Downloads = () => (
  <Card title="Take it along">
    <div className="ideas">
      {(
        [
          ["stock", "Stock"],
          ["ledger", "Stock book"],
          ["movements", "Seen by cameras"],
          ["bills", "Bills"],
          ["payments", "Payments"],
        ] as const
      ).map(([what, name]) => (
        <a key={what} href={`/api/export/${what}`} download>
          <Download size={15} aria-hidden /> {name}
        </a>
      ))}
    </div>
    <p className="small soft" style={{ marginTop: 10 }}>
      Tables for Excel.
    </p>
  </Card>
);

// --- the system -------------------------------------------------------------------------------------------------------

interface System {
  programs: Record<"worker" | "cameras", { ok: boolean; at: string | null; needed?: boolean }>;
  disk: { total: number; free: number; clips: number; clip_days: number };
  memory: { total: number; free: number; minutes: number; in_memory: boolean };
  computer: { cores: number; load: number; device: string | null; backend: string | null };
  backup: { at: string } | null;
  whatsapp: { on: boolean; used: number; free: number };
  cloud: { on: boolean; model: string; used: number; limit: number };
  address: string | null;
}
const gb = (n: number) => `${num(Math.round(n / 1e9))} GB`;

export function SystemScreen() {
  useTitle("System");
  const may = useMay();
  return (
    <div className="page">
      <Head title="System" under="The computer in your godown that does all this" />
      <Load<System> path="/api/system">
        {(s) => (
          <>
            <section className="tiles">
              <Tile name="Watching" icon={Camera} tone={s.programs.cameras.ok ? undefined : "bad"} under={s.programs.cameras.at ? `last sign ${ago(s.programs.cameras.at)}` : undefined}>
                {s.programs.cameras.ok ? "Runs" : s.programs.cameras.needed === false ? "No camera" : "Stopped"}
              </Tile>
              <Tile name="Comparing and learning" icon={Cpu} tone={s.programs.worker.ok ? undefined : "bad"} under={`${num(s.computer.cores)} cores, ${Math.min(100, Math.round((s.computer.load / s.computer.cores) * 100))} % busy`}>
                {s.programs.worker.ok ? "Runs" : "Stopped"}
              </Tile>
              <Tile name="Disk free" icon={HardDrive} tone={s.disk.free < 1e10 ? "warn" : undefined} under={`of ${gb(s.disk.total)}`}>
                {gb(s.disk.free)}
              </Tile>
              <Tile name="Full video kept" icon={MemoryStick} under={s.memory.in_memory ? "in memory, spares the disk" : "on disk"}>
                {lasting(s.memory.minutes)}
              </Tile>
            </section>
            <div className="two">
              <div className="stack wide">
                <Card title="Reached at">
                  <div className="row wrap">
                    <b className="grow code">{s.address ?? "Only on this computer"}</b>
                    {s.address && (
                      <B small icon={Copy} run={() => navigator.clipboard.writeText(s.address ?? "").then(() => say("Copied"))}>
                        Copy
                      </B>
                    )}
                  </div>
                  <p className="small soft" style={{ marginTop: 8 }}>
                    Everything is kept on this computer. Without internet it goes on working.
                  </p>
                </Card>
                {may("settings.manage") && <Options />}
              </div>
              <div className="stack wide">
                <Card title="Helpers from outside" flush>
                  <ul className="list">
                    <li>
                      <MessageCircle className="soft" aria-hidden />
                      <span className="grow">
                        <b>WhatsApp</b>
                        <br />
                        <span className="small soft">{s.whatsapp.on ? `${num(s.whatsapp.used)} of ${num(s.whatsapp.free)} free messages used this month` : "Not connected. Bills are uploaded here until then."}</span>
                      </span>
                      <Status tone={s.whatsapp.on ? "good" : "plain"}>{s.whatsapp.on ? "On" : "Off"}</Status>
                    </li>
                    <li>
                      <Cloud className="soft" aria-hidden />
                      <span className="grow">
                        <b>Cloud reader for hard bills</b>
                        <br />
                        <span className="small soft">{s.cloud.on ? `${num(s.cloud.used)} of ${num(s.cloud.limit)} used this month` : "Off. Nothing leaves this computer."}</span>
                      </span>
                      <Status tone={s.cloud.on ? "good" : "plain"}>{s.cloud.on ? "On" : "Off"}</Status>
                    </li>
                    <li>
                      <FileText className="soft" aria-hidden />
                      <span className="grow">
                        <b>Copy of the records</b>
                        <br />
                        <span className="small soft">{s.backup ? `Made ${ago(s.backup.at)}` : "No copy was made yet"}</span>
                      </span>
                      <Status tone={s.backup ? "good" : "warn"}>{s.backup ? "Safe" : "Missing"}</Status>
                    </li>
                  </ul>
                </Card>
              </div>
            </div>
          </>
        )}
      </Load>
    </div>
  );
}

interface Site {
  name: string;
  timezone: string;
  language: string;
  work_start: string;
  work_end: string;
  work_days: number[];
  options: { questions_per_day: number; grace_minutes: number; learning: string; summary: string; whatsapp_pictures: string };
}
function Options() {
  return <Load<Site> path="/api/site">{(s) => <OptionsForm key={JSON.stringify(s)} s={s} />}</Load>;
}
function OptionsForm({ s }: { s: Site }) {
  const { site } = useMe();
  const [v, setV] = useState(s);
  const opt = (more: Partial<Site["options"]>) => setV({ ...v, options: { ...v.options, ...more } });
  return (
    <Card title={`How ${site.name} works`}>
      <div className="stack">
        <Field name="Name of the godown">
          <In value={v.name} onText={(name) => setV({ ...v, name })} />
        </Field>
        <div className="fields">
          <Field name="Opens">
            <In type="time" value={v.work_start} onText={(work_start) => setV({ ...v, work_start })} />
          </Field>
          <Field name="Closes" hint="People seen after that are reported">
            <In type="time" value={v.work_end} onText={(work_end) => setV({ ...v, work_end })} />
          </Field>
        </div>
        <Field name="Working days">
          <span className="chips">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => (
              <button key={d} type="button" className="chip" aria-pressed={v.work_days.includes(i + 1)} onClick={() => setV({ ...v, work_days: v.work_days.includes(i + 1) ? v.work_days.filter((x) => x !== i + 1) : [...v.work_days, i + 1].sort() })}>
                {d}
              </button>
            ))}
          </span>
        </Field>
        <div className="fields">
          <Field name="Questions a day, at most">
            <Pick value={String(v.options.questions_per_day)} onPick={(n) => opt({ questions_per_day: Number(n) })} of={[...new Set([5, 10, 15, 30, 60, 200, v.options.questions_per_day])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: num(n) }))} />
          </Field>
          <Field name="Minutes to write down a dispatch before it asks">
            <Pick value={String(v.options.grace_minutes)} onPick={(n) => opt({ grace_minutes: Number(n) })} of={[...new Set([0, 5, 10, 20, 30, v.options.grace_minutes])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n ? many(n, "minute", "minutes") : "Ask at once" }))} />
          </Field>
        </div>
        <Switch on={v.options.learning === "on"} onSwitch={(on) => opt({ learning: on ? "on" : "off" })}>
          Learn from my answers by itself
        </Switch>
        <div>
          <B look="go" disabled={JSON.stringify(v) === JSON.stringify(s)} run={() => put("/api/site", v).then(() => refresh())} done="Saved">
            Save
          </B>
        </div>
      </div>
    </Card>
  );
}
