/** Stock, cartons, deliveries and dispatches. */
import { ArrowDownLeft, ArrowUpRight, Boxes, Check, Hash, LogIn, LogOut, MapPin, PackageCheck, PackageOpen, ScanLine, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { act } from "../lib/api.ts";
import { refresh, useData } from "../lib/data.ts";
import { useMay } from "../lib/me.tsx";
import { A, go, useRoute, useTitle } from "../lib/route.tsx";
import { date, many, moment, num, phone, rupees, shortRupees } from "../lib/say.ts";
import { cartonState, deliveryState, dispatchState } from "../lib/words.ts";
import { B, BA, Card, Cell, Chips, Empty, Field, Fold, Head, In, L, Load, Note, Sheet, Status, Stepper, Sure, Tile } from "../ui/bits.tsx";
import { Chart } from "../ui/chart.tsx";
import { type Carried, CarriedCard, Feed, type Happening, inCartons } from "../ui/rows.tsx";
import { InNow, type OutPage, OutNow, RunningOut } from "./quick.tsx";

interface StockRow {
  product_id: string;
  name: string;
  brand: string | null;
  category: string | null;
  pieces_per_carton: number | null;
  home_zone_id: string | null;
  pieces: number;
  bulk_cartons: number;
  labelled_cartons: number;
  open_cartons: number;
  open_pieces: number;
  loose_pieces: number;
  damaged_pieces: number;
  value_paisa?: number | null;
  low: boolean;
  days_left: number | null;
}
const letters = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

export function StockScreen() {
  useTitle("Stock");
  const { query } = useRoute();
  const [show, setShow] = useState<"all" | "low">(query.has("low") ? "low" : "all");
  const [text, setText] = useState("");
  const place = query.get("place");
  if (place) return <PlaceStock key={place} id={place} />;
  return (
    <div className="page">
      <Head title="Stock" under="What the records say is in the godown" />
      <Load<StockRow[]> path="/api/stock" lines={8}>
        {(rows) => {
          const low = rows.filter((r) => r.low);
          const found = (show === "low" ? low : rows).filter((r) => `${r.name} ${r.brand ?? ""} ${r.category ?? ""}`.toLowerCase().includes(text.trim().toLowerCase()));
          const worth = rows.reduce((a, r) => a + (r.value_paisa ?? 0), 0);
          return (
            <>
              <section className="tiles">
                <Tile name="Products" icon={Boxes}>
                  {num(rows.filter((r) => r.pieces > 0).length)}
                </Tile>
                <Tile name="Pieces" icon={Hash}>
                  {num(rows.reduce((a, r) => a + r.pieces, 0))}
                </Tile>
                <Tile name="Running low" icon={TriangleAlert} tone={low.length ? "warn" : undefined}>
                  {num(low.length)}
                </Tile>
                {worth > 0 && (
                  <Tile name="Worth at bill prices" icon={ShieldCheck}>
                    <span title={rupees(worth)}>{shortRupees(worth)}</span>
                  </Tile>
                )}
              </section>
              <div className="row wrap">
                <Chips
                  name="Which products"
                  value={show}
                  onPick={setShow}
                  of={[
                    { value: "all", label: "All" },
                    { value: "low", label: "Running low", count: low.length },
                  ]}
                />
                <span className="grow" style={{ maxWidth: 340 }}>
                  <In value={text} onText={setText} placeholder="Find a product" aria-label="Find a product" type="search" />
                </span>
              </div>
              <div className="card flush scroll">
                {found.length ? (
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th className="r">In stock</th>
                        <th className="r wide-only">Labelled</th>
                        <th className="r wide-only">Open</th>
                        <th className="r wide-only">Lasts</th>
                        {worth > 0 && <th className="r wide-only">Worth</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {found.map((r) => (
                        <tr key={r.product_id} data-link onClick={() => go(`/stock/${r.product_id}`)}>
                          <td>
                            <span className="goods">
                              <span className="goods-sign wide-only" aria-hidden>
                                {letters(r.name)}
                              </span>
                              <span>
                                <A to={`/stock/${r.product_id}`} onClick={(e) => e.stopPropagation()}>
                                  <b>{r.name}</b>
                                </A>
                                <br />
                                <span className="small soft">{[r.brand, r.category, r.pieces_per_carton && `${r.pieces_per_carton} in a carton`].filter(Boolean).join(" · ")}</span>
                              </span>
                            </span>
                          </td>
                          <td className="r">
                            <b>{num(r.pieces)}</b>
                            <br />
                            <span className="small soft">{r.pieces_per_carton ? inCartons(r.pieces, r.pieces_per_carton) : "pieces"}</span>
                            {r.low && (
                              <span className="phone-only">
                                <Status tone="warn">Running low</Status>
                              </span>
                            )}
                          </td>
                          <td className="r wide-only">{num(r.labelled_cartons)}</td>
                          <td className="r wide-only">{num(r.open_cartons)}</td>
                          <td className="r wide-only">{r.low ? <Status tone="warn">Low</Status> : r.days_left != null ? `${num(r.days_left)} days` : "–"}</td>
                          {worth > 0 && <td className="r wide-only">{shortRupees(r.value_paisa)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <Empty title={rows.length ? "Nothing fits" : "No products yet"} icon={Boxes}>
                    {!rows.length && <p>Products appear with the first bill, delivery or dispatch.</p>}
                  </Empty>
                )}
              </div>
            </>
          );
        }}
      </Load>
    </div>
  );
}

/** What stands at one place: the labelled cartons with that as their best known place. */
function PlaceStock({ id }: { id: string }) {
  const { data: places } = useData<{ id: string; name: string }[]>("/api/places");
  const name = places?.find((p) => p.id === id)?.name ?? "This place";
  return (
    <div className="page">
      <Head to="/stock" title={name} under="Labelled cartons that were last scanned or seen here" />
      <Load<{ id: string; code: string; product: string; product_id: string; pieces: number; pack_size: number; place_from: string | null; place_at: string | null }[]> path={`/api/cartons?place=${id}&limit=200`}>
        {(rows) => {
          const groups = new Map<string, typeof rows>();
          for (const r of rows) groups.set(r.product, [...(groups.get(r.product) ?? []), r]);
          return rows.length ? (
            [...groups].map(([product, of]) => (
              <Card key={product} title={product} more={<b>{many(of.length, "carton", "cartons")}</b>} flush>
                <div className="list">
                  {of.map((r) => (
                    <A key={r.id} to={`/carton/${r.code}`}>
                      <L>{r.code}</L>
                      <span className="grow small soft">
                        {r.place_from === "camera" ? "read by a camera" : "scanned"} {moment(r.place_at)}
                      </span>
                      <span className="n">
                        {num(r.pieces)} of {num(r.pack_size)}
                      </span>
                    </A>
                  ))}
                </div>
              </Card>
            ))
          ) : (
            <Empty title="No labelled carton is known here" icon={Boxes}>
              Only cartons with a label have a known place. Scan them here once.
            </Empty>
          );
        }}
      </Load>
    </div>
  );
}

interface ProductPage {
  product: { id: string; name: string; brand: string | null; category: string | null; pieces_per_carton: number | null; sale_price_paisa: number | null; home_zone: string | null; low_stock_pieces: number | null };
  stock: StockRow | null;
  counting: boolean;
  cartons: { id: string; code: string; state: string; pieces: number; place: string | null; place_from: string | null; place_at: string | null }[];
  history?: { day: string; pieces: number }[];
  bought?: { id: string; number: string; invoice_date: string; supplier: string; cartons: number; pieces: number; piece_cost_paisa: number }[];
  events?: Happening[];
}
export function ProductScreen({ id }: { id: string }) {
  return (
    <div className="page">
      <Load<ProductPage> path={`/api/stock/${id}`} lines={8}>
        {(p) => <Product of={p} />}
      </Load>
    </div>
  );
}
function Product({ of: { product: p, stock: s, cartons, history, bought, events, counting } }: { of: ProductPage }) {
  useTitle(p.name);
  const may = useMay();
  const places = [...cartons.reduce((m, c) => (c.place ? m.set(c.place, (m.get(c.place) ?? 0) + 1) : m), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  return (
    <>
      <Head to="/stock" title={p.name} under={[p.brand, p.category, p.pieces_per_carton && `${p.pieces_per_carton} pieces in a carton`].filter(Boolean).join(" · ")}>
        {may("stock.count") && (
          <B run={() => act("count_ask", { product: p.id, pack: p.pieces_per_carton }).then(() => refresh())} done="Somebody is asked to count it, without seeing the number">
            Have it counted
          </B>
        )}
      </Head>
      {counting ? (
        <Note>This product is being counted. Its numbers are hidden until the count is done.</Note>
      ) : (
        s && (
          <section className="tiles">
            <Tile name="Pieces in stock" icon={Boxes} under={p.pieces_per_carton ? inCartons(s.pieces, p.pieces_per_carton) : undefined}>
              {num(s.pieces)}
            </Tile>
            <Tile name="Labelled cartons" icon={PackageCheck} under={s.bulk_cartons ? `${num(s.bulk_cartons)} more without a label` : undefined}>
              {num(s.labelled_cartons)}
            </Tile>
            <Tile name="Open cartons" icon={PackageOpen} under={s.open_cartons ? `${num(s.open_pieces)} pieces in them` : undefined}>
              {num(s.open_cartons)}
            </Tile>
            {s.value_paisa != null && (
              <Tile name="Worth" icon={ShieldCheck} under={s.days_left != null ? `Lasts about ${num(s.days_left)} days` : undefined}>
                {shortRupees(s.value_paisa)}
              </Tile>
            )}
          </section>
        )
      )}
      <div className="two">
        <div className="stack wide">
          {history && history.some((h) => h.pieces) && (
            <Card title="Stock over two months">
              <Chart rows={history.map((h, i) => ({ key: h.day, label: date(h.day), tick: i % 14 === 0 ? date(h.day).slice(0, 5) : undefined, values: { pieces: h.pieces } }))} series={[{ key: "pieces", name: "Pieces", colour: "var(--in)" }]} name="Pieces in stock" head="Day" unit="pieces" form="line" high={170} />
            </Card>
          )}
          {events && events.length > 0 && (
            <Card title="What happened with it" flush>
              <Feed of={events.slice(0, 25)} days />
            </Card>
          )}
        </div>
        <div className="stack wide">
          <Card title="Where is it?" flush>
            {places.length ? (
              <ul className="list">
                {places.map(([place, n]) => (
                  <li key={place}>
                    <MapPin size={18} className="soft" aria-hidden />
                    <span className="grow">{place}</span>
                    <b className="n">{many(n, "carton", "cartons")}</b>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={p.home_zone ? `Usually at ${p.home_zone}` : "No place is known"} icon={MapPin}>
                Labelled cartons show their place here.
              </Empty>
            )}
          </Card>
          {cartons.length > 0 && (
            <Card title="Its cartons" flush>
              <ul className="list">
                {cartons.slice(0, 8).map((c) => (
                  <li key={c.id}>
                    <A to={`/carton/${c.id}`} className="link code grow">
                      {c.code}
                    </A>
                    <span className="small soft">{c.place ?? "–"}</span>
                    <b className="n">{num(c.pieces)}</b>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {bought && bought.length > 0 && (
            <Card title="Bought" flush>
              <ul className="list">
                {bought.slice(0, 6).map((b) => (
                  <li key={b.id}>
                    <span className="grow">
                      <A to={`/bills/${b.id}`} className="link">
                        {b.supplier}
                      </A>
                      <br />
                      <span className="small soft">
                        {date(b.invoice_date)} · {many(b.cartons, "carton", "cartons")}
                      </span>
                    </span>
                    <span className="n">{rupees(b.piece_cost_paisa)} a piece</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

interface CartonPage {
  id: string;
  code: string;
  product_id: string;
  product_name: string;
  pack_size: number;
  pieces: number;
  state: string;
  place_name: string | null;
  place_from: string | null;
  place_at: string | null;
  supplier: string | null;
  receiving_id: string | null;
  receiving: string | null;
  invoice_id: string | null;
  invoice: string | null;
  dispatch: { id: string; code: string } | null;
  contents: { product: string; pieces: number }[];
  story: Happening[];
}
export function CartonScreen({ id }: { id: string }) {
  return (
    <div className="page">
      <Load<CartonPage> path={`/api/carton/${encodeURIComponent(id)}`}>
        {(c) => {
          const s = cartonState(c.state);
          return (
            <>
              <Head to="/stock" title={c.code} under={c.product_name} />
              <div className="two">
                <Card title="Its whole story" flush>
                  <Feed of={c.story} days />
                </Card>
                <div className="label">
                  <div className="cells">
                    <Cell long name="State">
                      <Status tone={s.tone} icon={s.icon}>
                        {s.text}
                      </Status>
                    </Cell>
                    <Cell long name="Pieces inside" under={`of ${num(c.pack_size)}`}>
                      {num(c.pieces)}
                    </Cell>
                  </div>
                  <div className="cells">
                    <Cell long name="Best known place" under={c.place_from === "camera" ? "read by a camera" : c.place_from === "person" ? "scanned by a person" : undefined}>
                      {c.place_name ?? "Not known"}
                    </Cell>
                    <Cell long name="Since">
                      {moment(c.place_at)}
                    </Cell>
                  </div>
                  <div className="cells">
                    <Cell long name="Supplier">
                      {c.supplier ?? "–"}
                    </Cell>
                    <Cell long name="Came with" to={c.receiving_id ? `/in/${c.receiving_id}` : undefined}>
                      {c.receiving ?? "–"}
                    </Cell>
                  </div>
                  <div className="cells">
                    <Cell long name="Bill" to={c.invoice_id ? `/bills/${c.invoice_id}` : undefined}>
                      {c.invoice ?? "–"}
                    </Cell>
                    <Cell long name="Product" to={`/stock/${c.product_id}`}>
                      {c.product_name}
                    </Cell>
                  </div>
                </div>
              </div>
            </>
          );
        }}
      </Load>
    </div>
  );
}

/** Sixty lines "put a label on a carton" hide what matters. The numbers stand in the table beside. */
const story = (events: Happening[]) => events.filter((e) => !["carton_labelled", "carton_loaded", "cartons_loaded", "movement_seen"].includes(e.kind ?? ""));

// --- goods in --------------------------------------------------------------------------------------------------------

interface InRow {
  id: string;
  code: string;
  state: string;
  at: string;
  supplier: string | null;
  vehicle: string | null;
  invoice: string | null;
  cartons: number;
}
export function InsScreen() {
  useTitle("Goods in");
  const may = useMay();
  const [quick, setQuick] = useState(false);
  return (
    <div className="page">
      <Head title="Goods in" under="Counted by hand, compared with the bill, seen by the camera">
        {may("receiving.count") && (
          <B look="go" icon={ArrowDownLeft} run={() => setQuick(true)}>
            Goods are arriving
          </B>
        )}
      </Head>
      <Load<InRow[]> path="/api/in">
        {(rows) => (
          <div className="card flush list">
            {rows.length ? (
              rows.map((r) => {
                const s = deliveryState(r.state);
                return (
                  <A key={r.id} to={`/in/${r.id}`}>
                    <span className="sign t-in">
                      <LogIn size={17} aria-hidden />
                    </span>
                    <span className="grow">
                      <b>{r.supplier ?? "Supplier not named"}</b>
                      <br />
                      <span className="small soft">
                        {r.code} · {moment(r.at)}
                        {r.vehicle && ` · ${r.vehicle}`}
                        {r.invoice && ` · bill ${r.invoice}`}
                      </span>
                    </span>
                    <b className="n">{many(r.cartons, "carton", "cartons")}</b>
                    <span className="wide-only">
                      <Status tone={s.tone} icon={s.icon}>
                        {s.text}
                      </Status>
                    </span>
                  </A>
                );
              })
            ) : (
              <Empty title="Nothing has arrived yet" icon={LogIn} />
            )}
          </div>
        )}
      </Load>
      {quick && <InNow onClose={() => setQuick(false)} />}
    </div>
  );
}

interface InPage extends InRow {
  opened_at: string;
  counted_by_name: string | null;
  verified_by_name: string | null;
  invoice_id: string | null;
  lines: { id: string; product_id: string; product: string; pack_size: number; cartons: number; loose_pieces: number; damaged_pieces: number; counted_by: string; labelled: number }[];
  expected: { product_id: string; product: string; pack_size: number }[];
  compare: { product_id: string; product: string; invoiced_pieces: number; received_pieces: number; difference: number; pack_size: number; difference_paisa: number | null }[] | null;
  events?: Happening[];
  /** Not there for people who may not see what the cameras saw. */
  movements?: Carried[];
}
export function InScreen({ id }: { id: string }) {
  const may = useMay();
  const [adding, setAdding] = useState(false);
  const [sure, setSure] = useState<"cancel" | null>(null);
  const run = (name: string, values: Record<string, unknown>) => act(name, values).then(() => refresh());
  return (
    <div className="page">
      <Load<InPage & { invoice: { id: string; number: string } | null }> path={`/api/in/${id}`} lines={7}>
        {(d) => {
          const s = deliveryState(d.state);
          const seen = (d.movements ?? []).filter((m) => m.direction === "in" && m.verdict !== "no" && m.verdict !== "auto_no").reduce((a, m) => a + m.cartons, 0);
          const counted = d.lines.reduce((a, l) => a + l.cartons, 0);
          return (
            <>
              <Head to="/in" title={d.supplier ?? "Goods in"} under={`${d.code} · ${moment(d.opened_at)}${d.vehicle ? ` · ${d.vehicle}` : ""}`}>
                {d.state === "open" && may("carton.label") && (
                  <BA to={`/scan?in=${d.id}`} icon={ScanLine}>
                    Put labels on
                  </BA>
                )}
                {d.state === "open" && may("receiving.count") && (
                  <B icon={Hash} run={() => setAdding(true)}>
                    Enter a count
                  </B>
                )}
                {d.state === "open" && d.lines.length > 0 && may("receiving.count") && (
                  <B look="go" icon={Check} run={() => run("receiving_done", { receiving: d.id })} done="Counted">
                    Everything is counted
                  </B>
                )}
                {d.state === "counted" && may("receiving.verify") && (
                  <B look="go" icon={ShieldCheck} run={() => run("receiving_verify", { receiving: d.id })} done="Now it is stock">
                    Approve: take it into stock
                  </B>
                )}
              </Head>
              <section className="tiles">
                <Tile name="Counted by hand" icon={Hash} under={d.counted_by_name ?? undefined}>
                  {num(counted)}
                </Tile>
                {d.movements && (
                  <Tile name="Seen by the camera" icon={ArrowDownLeft} tone="in" under="a hint, never the stock">
                    {num(seen)}
                  </Tile>
                )}
                <Tile name="State" icon={PackageCheck} under={d.verified_by_name ? `Approved by ${d.verified_by_name}` : undefined}>
                  <span style={{ fontSize: 18 }}>{s.text}</span>
                </Tile>
              </section>
              <div className="two">
                <div className="stack wide">
                  <Card title="What was counted" flush>
                    {d.lines.length ? (
                      <Fold>
                        <table>
                          <thead>
                            <tr>
                              <th>Product</th>
                              <th className="r">Cartons</th>
                              <th className="r">Loose</th>
                              <th className="r">Damaged</th>
                              {d.compare && <th className="r">Against the bill</th>}
                            </tr>
                          </thead>
                          <tbody>
                            {d.lines.map((l) => {
                              const c = d.compare?.find((x) => x.product_id === l.product_id);
                              return (
                                <tr key={l.id} className={c?.difference ? "differs" : undefined}>
                                  <td>
                                    <A to={`/stock/${l.product_id}`} className="link">
                                      {l.product}
                                    </A>
                                    <br />
                                    <span className="small soft">{num(l.pack_size)} in a carton</span>
                                  </td>
                                  <td className="r">
                                    <b>{num(l.cartons)}</b>
                                  </td>
                                  <td className="r">{num(l.loose_pieces)}</td>
                                  <td className="r">{num(l.damaged_pieces)}</td>
                                  {d.compare && <td className="r">{c ? (c.difference ? <Status tone="bad">{`${c.difference > 0 ? "+" : ""}${num(c.difference)} pieces`}</Status> : <Status tone="good">Same</Status>) : "–"}</td>}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </Fold>
                    ) : (
                      <Empty title="Nothing counted yet" icon={Hash}>
                        {d.expected.length ? <p>The bill names {d.expected.map((e) => e.product).join(", ")}. The numbers on it are hidden, so that the count is honest.</p> : <p>Count each product as it comes in.</p>}
                      </Empty>
                    )}
                  </Card>
                  {!!d.movements?.length && (
                    <Card title="Seen at the door" flush>
                      <div className="list">
                        {d.movements.slice(0, 6).map((m) => (
                          <CarriedCard key={m.id} of={m} />
                        ))}
                      </div>
                    </Card>
                  )}
                </div>
                <div className="stack wide">
                  {d.invoice && (
                    <Card title="Bill">
                      <A to={`/bills/${d.invoice.id}`} className="link">
                        Bill {d.invoice.number}
                      </A>
                    </Card>
                  )}
                  {d.events && (
                    <Card title="Its story" flush>
                      <Feed of={story(d.events)} days />
                    </Card>
                  )}
                  {(d.state === "open" || d.state === "counted") && may("receiving.verify") && (
                    <B look="quiet" run={() => setSure("cancel")}>
                      Cancel this delivery
                    </B>
                  )}
                </div>
              </div>
              {adding && <CountSheet of={d} onClose={() => setAdding(false)} />}
              {sure === "cancel" && <Sure title="Cancel this delivery?" text="It stays in the book, marked as cancelled. Nothing goes into stock." yes="Cancel it" look="stop" reason="Why?" onClose={() => setSure(null)} run={(reason) => run("receiving_cancel", { receiving: d.id, reason })} />}
            </>
          );
        }}
      </Load>
    </div>
  );
}

function CountSheet({ of: d, onClose }: { of: InPage; onClose: () => void }) {
  const { data: products } = useData<{ id: string; name: string; pieces_per_carton: number | null }[]>("/api/products");
  const [name, setName] = useState(d.expected.find((e) => !d.lines.some((l) => l.product_id === e.product_id))?.product ?? "");
  const [n, setN] = useState({ cartons: 1, loose: 0, damaged: 0 });
  const p = products?.find((x) => x.name.toLowerCase() === name.trim().toLowerCase()) ?? products?.find((x) => name.trim().toLowerCase().startsWith(x.name.toLowerCase()));
  return (
    <Sheet title="Enter a count" onClose={onClose}>
      <Field name="Product" hint={name && products && !p ? "Not known yet. Add it under Stock, or with its bill." : undefined}>
        <In value={name} onText={setName} list="all" autoFocus />
      </Field>
      <datalist id="all">{products?.map((x) => <option key={x.id} value={x.name} />)}</datalist>
      <Field name={`Cartons${p?.pieces_per_carton ? ` of ${p.pieces_per_carton}` : ""}`}>
        <Stepper name="Cartons" value={n.cartons} onNum={(cartons) => setN({ ...n, cartons })} />
      </Field>
      <div className="fields">
        <Field name="Loose pieces">
          <Stepper name="Loose pieces" value={n.loose} onNum={(loose) => setN({ ...n, loose })} />
        </Field>
        <Field name="Damaged pieces">
          <Stepper name="Damaged pieces" value={n.damaged} onNum={(damaged) => setN({ ...n, damaged })} />
        </Field>
      </div>
      <B
        look="go"
        wide
        disabled={!p}
        done="Written down"
        run={async () => {
          await act("receiving_count", { receiving: d.id, product: p?.id, pack: p?.pieces_per_carton ?? 1, ...n });
          refresh();
          onClose();
        }}
      >
        Save the count
      </B>
    </Sheet>
  );
}

// --- goods out -------------------------------------------------------------------------------------------------------

interface OutRow {
  id: string;
  code: string;
  state: string;
  at: string;
  customer: string | null;
  vehicle: string | null;
  cartons: number;
  loaded: number;
}
export function OutsScreen() {
  useTitle("Goods out");
  const may = useMay();
  const [quick, setQuick] = useState(false);
  return (
    <div className="page">
      <Head title="Goods out" under="Nothing should pass the door that is not approved here">
        {may("dispatch.create") && (
          <B look="go" icon={ArrowUpRight} run={() => setQuick(true)}>
            Goods are going out
          </B>
        )}
      </Head>
      <Load<OutRow[]> path="/api/out">
        {(rows) => (
          <div className="card flush list">
            {rows.length ? (
              rows.map((r) => {
                const s = dispatchState(r.state);
                return (
                  <A key={r.id} to={`/out/${r.id}`}>
                    <span className="sign t-out">
                      <LogOut size={17} aria-hidden />
                    </span>
                    <span className="grow">
                      <b>{r.customer ?? "Customer not named"}</b>
                      <br />
                      <span className="small soft">
                        {r.code} · {moment(r.at)}
                        {r.vehicle && ` · ${r.vehicle}`}
                      </span>
                    </span>
                    <b className="n">{many(r.cartons, "carton", "cartons")}</b>
                    <span className="wide-only">
                      <Status tone={s.tone} icon={s.icon}>
                        {s.text}
                      </Status>
                    </span>
                  </A>
                );
              })
            ) : (
              <Empty title="Nothing has gone out yet" icon={LogOut} />
            )}
          </div>
        )}
      </Load>
      {quick && <OutNow onClose={() => setQuick(false)} />}
    </div>
  );
}

interface OutWhole extends OutPage {
  customer_phone: string | null;
  vehicle: string | null;
  driver: string | null;
  created_at: string;
  created_by_name: string | null;
  authorised_by_name: string | null;
  closed_at: string | null;
  events?: Happening[];
  loads: { code: string | null }[];
}
export function OutScreen({ id }: { id: string }) {
  const may = useMay();
  const [sure, setSure] = useState(false);
  const run = (name: string, values: Record<string, unknown>) => act(name, values).then(() => refresh());
  return (
    <div className="page">
      <Load<OutWhole> path={`/api/out/${id}`} lines={7}>
        {(d) => {
          const s = dispatchState(d.state);
          const open = d.state === "authorised" || d.state === "loading";
          return (
            <>
              <Head to="/out" title={d.customer ?? "Goods out"} under={[d.code, moment(d.created_at), d.vehicle, d.driver, d.customer_phone && phone(d.customer_phone)].filter(Boolean).join(" · ")}>
                {d.state === "draft" && may("dispatch.authorise") && (
                  <B look="go" icon={ShieldCheck} run={() => run("dispatch_authorise", { dispatch: d.id })} done="Approved for 24 hours">
                    Approve
                  </B>
                )}
                {d.state !== "closed" && d.state !== "cancelled" && may("dispatch.create") && (
                  <B look="quiet" run={() => setSure(true)}>
                    Cancel it
                  </B>
                )}
                <Status tone={s.tone} icon={s.icon}>
                  {s.text}
                </Status>
              </Head>
              {open && <RunningOut id={d.id} />}
              <div className="two">
                <div className="stack wide">
                  <Card title="What may leave" flush>
                    <Fold>
                      <table>
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th className="r">Approved</th>
                            <th className="r">Loaded</th>
                            <th className="r wide-only">In stock</th>
                            {open && <th />}
                          </tr>
                        </thead>
                        <tbody>
                          {d.lines.map((l) => {
                            const loaded = d.compare.find((c) => c.product_id === l.product_id)?.loaded ?? 0;
                            const off = d.state === "closed" && loaded !== l.pieces;
                            return (
                              <tr key={l.product_id} className={off ? "differs" : undefined}>
                                <td>
                                  <A to={`/stock/${l.product_id}`} className="link">
                                    {l.product}
                                  </A>
                                </td>
                                <td className="r">
                                  <b>{many(l.cartons, "carton", "cartons")}</b>
                                  {l.loose_pieces > 0 && ` + ${num(l.loose_pieces)}`}
                                </td>
                                <td className="r">{inCartons(loaded, l.pack_size)}</td>
                                <td className="r wide-only">{inCartons(l.in_stock, l.pack_size)}</td>
                                {open && (
                                  <td className="r">
                                    {!l.label_cartons && may("dispatch.load") && <LoadCount dispatch={d.id} line={l} loaded={loaded} />}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </Fold>
                    {open && may("dispatch.close") && (
                      <div className="card-foot row wrap">
                        {d.lines.some((l) => l.label_cartons) && may("dispatch.load") && (
                          <BA to={`/scan?out=${d.id}`} icon={ScanLine}>
                            Scan the cartons
                          </BA>
                        )}
                        <B look="go" icon={PackageCheck} run={() => run("dispatch_close", { dispatch: d.id })} done="Closed. The stock went down.">
                          The goods have left
                        </B>
                      </div>
                    )}
                  </Card>
                  {!!d.movements?.length && (
                    <Card title="Seen at the door" flush>
                      <div className="list">
                        {d.movements.slice(0, 8).map((m) => (
                          <CarriedCard key={m.id} of={m} />
                        ))}
                      </div>
                    </Card>
                  )}
                </div>
                {d.events && (
                  <Card title="Its story" flush>
                    <Feed of={story(d.events)} days />
                  </Card>
                )}
              </div>
              {sure && <Sure title="Cancel this dispatch?" text="Nothing of it may leave any more." yes="Cancel it" look="stop" reason="Why?" onClose={() => setSure(false)} run={(reason) => run("dispatch_cancel", { dispatch: d.id, reason })} />}
            </>
          );
        }}
      </Load>
    </div>
  );
}

function LoadCount({ dispatch, line, loaded }: { dispatch: string; line: OutPage["lines"][number]; loaded: number }) {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(loaded ? Math.floor(loaded / line.pack_size) : line.cartons);
  return (
    <>
      <B small run={() => setOpen(true)}>
        Count
      </B>
      {open && (
        <Sheet title={`${line.product}: how many left?`} onClose={() => setOpen(false)}>
          <Stepper name="Cartons" value={n} onNum={setN} />
          <B look="go" wide run={() => act("dispatch_load_count", { dispatch, product: line.product_id, pack: line.pack_size, cartons: n, loose: 0 }).then(() => (refresh(), setOpen(false)))} done="Written down">
            Save
          </B>
        </Sheet>
      )}
    </>
  );
}
