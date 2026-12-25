/** Bills: read by the computer, checked by a person beside the picture, and never proof that goods arrived. */
import { Check, CloudUpload, FileText, Keyboard, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { act, post, put } from "../lib/api.ts";
import { refresh, useData } from "../lib/data.ts";
import { lineAmount } from "../lib/line.ts";
import { useMay } from "../lib/me.tsx";
import { A, go, useRoute, useTitle } from "../lib/route.tsx";
import { date, many, moment, num, rupees, shortRupees } from "../lib/say.ts";
import { billStatus, paperState } from "../lib/words.ts";
import { B, Card, Chips, complain, Empty, Field, Fold, Head, In, Load, MoneyIn, Note, NumIn, Pick, say, Sheet, Status, Sure, Trouble, Wait } from "../ui/bits.tsx";
import { Feed, type Happening } from "../ui/rows.tsx";

interface BillRow {
  id: string;
  number: string | null;
  code: string;
  supplier: string | null;
  invoice_date: string | null;
  total_paisa: number | null;
  paid_paisa: number;
  status: string;
  created_at: string;
  source: string | null;
  cartons: number;
}
interface Paper {
  id: string;
  state: string;
  sender_name: string | null;
  received_at: string;
  file_name: string | null;
}
type Show = "all" | "check" | "waiting" | "difference" | "matched" | "unpaid";
const FROM: Record<string, string> = { whatsapp: "WhatsApp", upload: "uploaded", share: "shared from a phone", camera: "photographed" };

export function BillsScreen() {
  useTitle("Bills");
  const { query } = useRoute();
  const [show, setShow] = useState<Show>(query.has("check") ? "check" : query.has("waiting_for_goods") ? "waiting" : "all");
  const pick = useRef<HTMLInputElement>(null);
  const paper = query.get("paper");
  // The phone's "Share" menu ended here (see public/sw.js).
  const shared = query.get("shared");
  useEffect(() => {
    if (shared === null) return;
    say(shared === "0" ? "That could not be taken. Sign in here once, then share it again." : "It is being read. That takes a few seconds.");
    go("/bills", true);
  }, [shared]);
  const send = async (files: FileList | File[]) => {
    for (const f of files) {
      const form = new FormData();
      form.set("file", f);
      form.set("source", "upload");
      try {
        const r = await post<{ new: boolean; bill: string | null }>("/api/bills", form);
        say(r.new ? "It is being read. That takes a few seconds." : "This paper was here before");
      } catch (e) {
        complain(e);
      }
    }
    refresh("/api/bills");
  };
  return (
    <div
      className="page"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void send(e.dataTransfer.files);
      }}
    >
      <Head title="Bills" under="Photo or PDF. A bill is what the supplier says, not what arrived.">
        <input ref={pick} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => e.target.files && void send(e.target.files)} />
        <B
          look="quiet"
          icon={Keyboard}
          run={async () => {
            const bill = await act<{ id: string }>("invoice_by_hand");
            refresh("/api/bills");
            go(`/bills/${bill.id}`);
          }}
        >
          Type one in
        </B>
        <B look="go" icon={CloudUpload} run={() => pick.current?.click()}>
          Add a bill
        </B>
      </Head>
      <Load<{ bills: BillRow[]; n: Record<string, number>; papers: Paper[] }> path={`/api/bills?show=${show}`} keep>
        {(d) => (
          <>
            <Chips
              name="Which bills"
              value={show}
              onPick={setShow}
              of={[
                { value: "all", label: "All" },
                { value: "check", label: "Please check", count: d.n.check },
                { value: "waiting", label: "Goods not here", count: d.n.waiting },
                { value: "difference", label: "Differ", count: d.n.difference },
                { value: "matched", label: "Match" },
                { value: "unpaid", label: "Not paid", count: d.n.unpaid },
              ]}
            />
            {d.papers.length > 0 && (
              <div className="card flush list">
                {d.papers.map((p) => {
                  const s = paperState(p.state);
                  return (
                    <div key={p.id}>
                      <FileText className="soft" aria-hidden />
                      <span className="grow">
                        <A to={`/bills?paper=${p.id}`} className="link">
                          <b>{p.file_name ?? "Paper"}</b>
                        </A>
                        <br />
                        <span className="small soft">
                          {p.sender_name ?? "Uploaded"} · {moment(p.received_at)}
                        </span>
                      </span>
                      <Status tone={s.tone} icon={s.icon}>
                        {s.text}
                      </Status>
                      {p.state === "failed" && <B small icon={RefreshCw} aria-label="Read it again" run={() => post(`/api/document/${p.id}/again`).then(() => refresh("/api/bills"))} />}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="card flush list">
              {d.bills.length ? (
                d.bills.map((b) => {
                  const s = billStatus(b.status);
                  return (
                    <A key={b.id} to={`/bills/${b.id}`}>
                      <span className="sign">
                        <FileText size={17} aria-hidden />
                      </span>
                      <span className="grow">
                        <b>{b.supplier ?? "Supplier not read"}</b>
                        <br />
                        <span className="small soft">
                          {b.number ? `Bill ${b.number}` : b.code} · {date(b.invoice_date ?? b.created_at)} · {many(b.cartons, "carton", "cartons")}
                          {b.source && ` · ${FROM[b.source] ?? b.source}`}
                        </span>
                      </span>
                      <b className="n" title={rupees(b.total_paisa)}>
                        {shortRupees(b.total_paisa)}
                      </b>
                      <span className="wide-only">
                        <Status tone={s.tone} icon={s.icon}>
                          {s.text}
                        </Status>
                      </span>
                    </A>
                  );
                })
              ) : (
                <Empty title={show === "all" ? "No bills yet" : "Nothing here"} icon={FileText}>
                  {show === "all" && <p>Drop a photo or a PDF here, or press Add a bill.</p>}
                </Empty>
              )}
            </div>
          </>
        )}
      </Load>
      {paper && <PaperSheet id={paper} onClose={() => go("/bills", true)} />}
    </div>
  );
}

/** One paper that came in: its bill if it was read, else its picture and the way to type it in. */
function PaperSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: d, error } = useData<Paper & { bill: string | null; pages: number | null; caption: string | null }>(`/api/document/${id}`);
  useEffect(() => {
    if (d?.bill) go(`/bills/${d.bill}`, true);
  }, [d?.bill]);
  const s = d && paperState(d.state);
  return (
    <Sheet title={d?.file_name ?? "Paper"} onClose={onClose} wide>
      {error && <Trouble error={error} />}
      {d && s && !d.bill && (
        <>
          <div className="row wrap">
            <span className="grow small soft">
              {d.sender_name ?? "Uploaded"} · {moment(d.received_at)}
            </span>
            <Status tone={s.tone} icon={s.icon}>
              {s.text}
            </Status>
          </div>
          {d.caption && <p>{d.caption}</p>}
          {Array.from({ length: Math.min(d.pages ?? 1, 6) }, (_, i) => (
            <img key={i} src={`/api/document/${d.id}/page/${i}`} alt={`Page ${i + 1}`} style={{ width: "100%", borderRadius: 14 }} />
          ))}
          <div className="row wrap">
            <B
              look="go"
              icon={Keyboard}
              run={async () => {
                const bill = await act<{ id: string }>("invoice_by_hand", { document: d.id });
                refresh("/api/bills");
                go(`/bills/${bill.id}`, true);
              }}
            >
              Type it in beside the picture
            </B>
            {d.state === "failed" && (
              <B icon={RefreshCw} run={() => post(`/api/document/${d.id}/again`).then(() => refresh("/api/bills"))} done="It is being read again">
                Read it again
              </B>
            )}
          </div>
        </>
      )}
      {!d && !error && <Wait />}
    </Sheet>
  );
}

interface Line {
  id: string;
  description: string;
  raw_text: string | null;
  product_id: string | null;
  product: string | null;
  product_from: string | null;
  cartons: number | null;
  pack_size: number | null;
  loose_pieces: number;
  rate_paisa: number | null;
  rate_per: "piece" | "carton";
  discount_paisa: number;
  amount_paisa: number | null;
  adds_up: boolean | null;
  spot: { at: number[]; page: number } | null;
  /** Typed in just now: its amount follows from the numbers until somebody types another one. */
  auto?: boolean;
}
const NEW = "+";
let fresh = 0;
const emptyLine = (): Line => ({ id: `${NEW}${++fresh}`, description: "", raw_text: null, product_id: null, product: null, product_from: null, cartons: null, pack_size: null, loose_pieces: 0, rate_paisa: null, rate_per: "carton", discount_paisa: 0, amount_paisa: null, adds_up: null, spot: null, auto: true });
interface BillPage {
  id: string;
  code: string;
  number: string | null;
  supplier_id: string | null;
  supplier: string | null;
  invoice_date: string | null;
  due_date: string | null;
  discount_paisa: number;
  tax_paisa: number;
  other_paisa: number;
  total_paisa: number | null;
  state: string;
  status: string;
  lines: Line[];
  paper: { id: string; pages: number; source: string; sender_name: string | null; received_at: string; reader: string | null } | null;
  checks: { ok: boolean; code: string; text: string }[];
  deliveries: { id: string; code: string; state: string }[];
  events: Happening[];
  paid_paisa: number;
}
export function BillScreen({ id }: { id: string }) {
  return (
    <div className="page">
      <Load<BillPage> path={`/api/bill/${id}`} lines={8}>
        {(b) => <Bill key={`${b.state}${b.lines.length}`} b={b} />}
      </Load>
    </div>
  );
}

function Bill({ b }: { b: BillPage }) {
  useTitle(b.number ? `Bill ${b.number}` : b.code);
  const may = useMay();
  const { data: products } = useData<{ id: string; name: string; pieces_per_carton: number | null }[]>("/api/products");
  const { data: suppliers } = useData<{ id: string; name: string }[]>("/api/suppliers");
  const [v, setV] = useState(b);
  const [touched, setTouched] = useState(false);
  const [on, setOn] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!touched) setV(b);
  }, [b, touched]);
  const s = billStatus(b.status);
  const open = b.state === "check";
  const edit = (more: Partial<BillPage>) => (setTouched(true), setV({ ...v, ...more }));
  const line = (id: string, more: Partial<Line>) =>
    edit({
      lines: v.lines.map((l) => {
        if (l.id !== id) return l;
        const now = { ...l, ...more, auto: l.auto && !("amount_paisa" in more) };
        return now.auto ? { ...now, amount_paisa: lineAmount(now) } : now;
      }),
    });
  const choose = (l: Line, id: string, pack?: number | null) => line(l.id, id ? { product_id: id, product_from: "person", pack_size: l.pack_size ?? pack ?? products?.find((p) => p.id === id)?.pieces_per_carton ?? null } : { product_id: null });
  const [adding, setAdding] = useState<{ what: "product"; line: Line } | { what: "supplier" } | null>(null);
  const save = () =>
    put(`/api/bill/${b.id}`, {
      supplier_id: v.supplier_id,
      number: v.number,
      invoice_date: v.invoice_date,
      due_date: v.due_date,
      discount_paisa: v.discount_paisa,
      tax_paisa: v.tax_paisa,
      other_paisa: v.other_paisa,
      total_paisa: v.total_paisa,
      lines: v.lines.filter((l) => !l.id.startsWith(NEW) || l.product_id || l.description || l.amount_paisa).map(({ id, description, product_id, cartons, pack_size, loose_pieces, rate_paisa, rate_per, discount_paisa, amount_paisa }) => ({ id: id.startsWith(NEW) ? null : id, description: description || (products?.find((p) => p.id === product_id)?.name ?? ""), product_id, cartons, pack_size, loose_pieces, rate_paisa, rate_per, discount_paisa, amount_paisa })),
    }).then(() => {
      setTouched(false);
      refresh();
    });
  const bad = b.checks.filter((c) => !c.ok);
  const spot = v.lines.find((l) => l.id === on)?.spot;
  return (
    <>
      <Head to="/bills" title={b.supplier ?? "Supplier not read"} under={[b.number ? `Bill ${b.number}` : b.code, date(b.invoice_date), b.paper && `${FROM[b.paper.source] ?? b.paper.source}, ${moment(b.paper.received_at)}`].filter(Boolean).join(" · ")}>
        <Status tone={s.tone} icon={s.icon}>
          {s.text}
        </Status>
        {open && touched && (
          <B look="go" run={save} done="Saved and calculated again">
            Save changes
          </B>
        )}
        {open && !touched && (
          <B look="go" icon={Check} run={() => act("invoice_confirm", { invoice: b.id }).then(() => refresh())} done="Confirmed. Its names are remembered.">
            It is right
          </B>
        )}
      </Head>
      {bad.length > 0 && open && (
        <Note tone="warn">
          {bad.map((c) => (
            <div key={c.code}>{c.text[0].toUpperCase() + c.text.slice(1)}</div>
          ))}
        </Note>
      )}
      <div className="two">
        <div className="stack wide">
          <Card title={b.lines.some((l) => l.raw_text) ? "What was read" : "What stands on it"} flush>
            <Fold>
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th className="r">Cartons</th>
                    <th className="r">In a carton</th>
                    <th className="r">Rate</th>
                    <th className="r">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {v.lines.map((l) => (
                    <tr key={l.id} className={l.adds_up === false ? "differs" : undefined} onMouseEnter={() => setOn(l.id)} onMouseLeave={() => setOn(null)}>
                      <td style={{ minWidth: 210 }}>
                        {open ? (
                          <Pick
                            value={l.product_id ?? ""}
                            empty={l.description || "Which product?"}
                            onPick={(id) => (id === NEW ? setAdding({ what: "product", line: l }) : choose(l, id))}
                            of={[...(may("catalogue.manage") ? [{ value: NEW, label: "A new product…" }] : []), ...(products?.map((p) => ({ value: p.id, label: p.name })) ?? [])]}
                            aria-label="Product"
                          />
                        ) : (
                          <A to={`/stock/${l.product_id}`} className="link">
                            {l.product ?? l.description}
                          </A>
                        )}
                        <span className="small soft" style={{ display: "block" }}>
                          {l.id.startsWith(NEW) ? "Typed in by you" : `On the paper: ${l.description || l.raw_text || "not readable"}`}
                          {l.product_from === "learned" && " · known from this supplier"}
                          {l.product_from === "similar" && " · similar name, please look"}
                          {open && (
                            <>
                              {" · "}
                              <button type="button" className="link small" onClick={() => edit({ lines: v.lines.filter((x) => x.id !== l.id) })}>
                                Take away
                              </button>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="r">{open ? <Small value={l.cartons} onNum={(cartons) => line(l.id, { cartons })} name="Cartons" /> : num(l.cartons)}</td>
                      <td className="r">{open ? <Small value={l.pack_size} onNum={(pack_size) => line(l.id, { pack_size })} name="Pieces in a carton" /> : num(l.pack_size)}</td>
                      <td className="r">
                        {open ? <span style={{ display: "inline-block", width: 104 }}><MoneyIn value={l.rate_paisa} onPaisa={(rate_paisa) => line(l.id, { rate_paisa })} aria-label="Rate" /></span> : rupees(l.rate_paisa)}
                        <br />
                        {open ? (
                          <button type="button" className="link small" onClick={() => line(l.id, { rate_per: l.rate_per === "piece" ? "carton" : "piece" })} aria-label={`Rate is for a ${l.rate_per}. Change it`}>
                            a {l.rate_per}
                          </button>
                        ) : (
                          <span className="small soft">a {l.rate_per}</span>
                        )}
                      </td>
                      <td className="r">
                        <b>{open ? <span style={{ display: "inline-block", width: 122 }}><MoneyIn value={l.amount_paisa} onPaisa={(amount_paisa) => line(l.id, { amount_paisa })} aria-label="Amount" /></span> : rupees(l.amount_paisa)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>Total on the bill</td>
                    <td className="r">{open ? <span style={{ display: "inline-block", width: 122 }}><MoneyIn value={v.total_paisa} onPaisa={(total_paisa) => edit({ total_paisa })} aria-label="Total" /></span> : rupees(b.total_paisa)}</td>
                  </tr>
                </tfoot>
              </table>
            </Fold>
            {open && (
              <div className="card-foot">
                <B small icon={Plus} run={() => edit({ lines: [...v.lines, emptyLine()] })}>
                  {v.lines.length ? "One more line" : "The first line"}
                </B>
              </div>
            )}
          </Card>
          {open && (
            <Card>
              <div className="fields">
                <Field name="Supplier">
                  <Pick value={v.supplier_id ?? ""} empty="Choose" onPick={(id) => (id === NEW ? setAdding({ what: "supplier" }) : edit({ supplier_id: id || null }))} of={[...(may("catalogue.manage") ? [{ value: NEW, label: "A new supplier…" }] : []), ...(suppliers?.map((x) => ({ value: x.id, label: x.name })) ?? [])]} />
                </Field>
                <Field name="Number of the bill">
                  <In value={v.number ?? ""} onText={(number) => edit({ number: number || null })} />
                </Field>
                <Field name="Date">
                  <In value={v.invoice_date ?? ""} onText={(d) => edit({ invoice_date: d || null })} type="date" />
                </Field>
              </div>
            </Card>
          )}
          {b.deliveries.length > 0 && (
            <Card title="Goods that came for it" flush>
              <div className="list">
                {b.deliveries.map((d) => (
                  <A key={d.id} to={`/in/${d.id}`}>
                    <b className="grow code">{d.code}</b>
                  </A>
                ))}
              </div>
            </Card>
          )}
          <Card title="Its story" flush>
            <Feed of={b.events} days />
          </Card>
          {b.state !== "cancelled" && may("invoice.check") && (
            <B look="quiet" icon={Trash2} run={() => setAway(true)}>
              This is not a bill of ours
            </B>
          )}
        </div>
        <div className="stack">
          {b.paper ? (
            Array.from({ length: Math.max(1, b.paper.pages) }, (_, n) => (
              <div key={n} className="paper-view">
                <img className="paper" src={`/api/document/${b.paper?.id}/page/${n}`} alt={`Page ${n + 1} of the bill`} />
                {spot && spot.page === n && <Spot at={spot.at} />}
              </div>
            ))
          ) : (
            <Note>This bill was typed in by hand; there is no picture.</Note>
          )}
          {b.paper && <p className="small soft">{b.paper.reader === "ocr" ? "Read on this computer. Nothing was sent anywhere." : b.paper.reader === "pdf" ? "The text was taken from the PDF." : b.paper.reader === "cloud" ? "Read with help from the cloud." : ""} Point at a line to see where it stands.</p>}
        </div>
      </div>
      {adding?.what === "product" && (
        <NewOne
          title="A new product"
          name={adding.line.description}
          pack
          onClose={() => setAdding(null)}
          save={async (name, pack) => {
            const p = await post<{ id: string }>("/api/product", { name, pieces_per_carton: pack });
            refresh("/api/products");
            choose(adding.line, p.id, pack);
          }}
        />
      )}
      {adding?.what === "supplier" && (
        <NewOne
          title="A new supplier"
          onClose={() => setAdding(null)}
          save={async (name) => {
            const x = await post<{ id: string }>("/api/supplier", { name });
            refresh("/api/suppliers");
            edit({ supplier_id: x.id });
          }}
        />
      )}
      {away && <Sure title="Put this bill aside?" text="It stays in the book, marked as cancelled." yes="Put it aside" look="stop" reason="Why?" onClose={() => setAway(false)} run={(reason) => act("invoice_cancel", { invoice: b.id, reason }).then(() => (refresh(), go("/bills")))} />}
    </>
  );
}

function NewOne({ title, name = "", pack, save, onClose }: { title: string; name?: string; pack?: boolean; save: (name: string, pack: number | null) => Promise<unknown>; onClose: () => void }) {
  const [v, setV] = useState<{ name: string; pack: number | null }>({ name, pack: null });
  return (
    <Sheet title={title} onClose={onClose}>
      <Field name="Name">
        <In value={v.name} onText={(n) => setV({ ...v, name: n })} autoFocus maxLength={120} />
      </Field>
      {pack && (
        <Field name="Pieces in one carton">
          <NumIn value={v.pack} least={1} onNum={(n) => setV({ ...v, pack: n })} />
        </Field>
      )}
      <B look="go" wide icon={Check} disabled={!v.name.trim() || (pack && !v.pack)} run={() => save(v.name.trim(), v.pack).then(onClose)}>
        Add
      </B>
    </Sheet>
  );
}

const Small = ({ value, onNum, name }: { value: number | null; onNum: (n: number | null) => void; name: string }) => (
  <span style={{ display: "inline-block", width: 74 }}>
    <NumIn value={value} onNum={onNum} aria-label={name} />
  </span>
);

/** Four corners on the paper, each 0 to 1. */
function Spot({ at }: { at: number[] }) {
  const xs = at.filter((_, i) => i % 2 === 0);
  const ys = at.filter((_, i) => i % 2 === 1);
  const [x, y, r, t] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return <mark style={{ left: `${x * 100 - 0.6}%`, top: `${y * 100 - 0.4}%`, width: `${(r - x) * 100 + 1.2}%`, height: `${(t - y) * 100 + 0.8}%` }} />;
}
