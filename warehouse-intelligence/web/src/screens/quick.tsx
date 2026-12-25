/** Goods are going out, or arriving, right now: written down and approved in a few taps, so that what the
 *  cameras see has something to be compared with. */
import { Check, PackageCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { act, post } from "../lib/api.ts";
import { refresh, useData } from "../lib/data.ts";
import { useMay } from "../lib/me.tsx";
import { A, go } from "../lib/route.tsx";
import { many, num } from "../lib/say.ts";
import { B, Card, Field, In, NumIn, Sheet, Status, Stepper } from "../ui/bits.tsx";
import type { Carried } from "../ui/rows.tsx";

interface Product {
  id: string;
  name: string;
  brand: string | null;
  pieces_per_carton: number | null;
}
interface Wanted {
  name: string;
  cartons: number;
  /** Only for a product that is new. */
  pack: number | null;
  have: number | null;
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const known = (all: Product[] | undefined, name: string) => all?.find((p) => same(p.name, name) || same(`${p.name} ${p.brand ?? ""}`, name));

/** Finds the customer or supplier by name; a new name is added. */
async function partner(kind: "customer" | "supplier", rows: { id: string; name: string }[] | undefined, name: string): Promise<string | null> {
  if (!name.trim()) return null;
  return rows?.find((r) => same(r.name, name))?.id ?? (await post<{ id: string }>(`/api/${kind}`, { name: name.trim() })).id;
}

export function OutNow({ onClose }: { onClose: () => void }) {
  const may = useMay();
  const { data: products } = useData<Product[]>("/api/products");
  const { data: customers } = useData<{ id: string; name: string }[]>("/api/customers");
  const [who, setWho] = useState("");
  const [rows, setRows] = useState<Wanted[]>([{ name: "", cartons: 1, pack: 12, have: null }]);
  const put = (i: number, more: Partial<Wanted>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...more } : r)));
  const good = rows.every((r) => r.name.trim() && r.cartons > 0 && (known(products, r.name)?.pieces_per_carton || r.pack));
  const save = async () => {
    const lines = [];
    for (const r of rows) {
      let p = known(products, r.name);
      const pack = p?.pieces_per_carton ?? r.pack ?? 1;
      if (!p) {
        p = await post<Product>("/api/product", { name: r.name.trim(), pieces_per_carton: pack, label_cartons: false });
        if (r.have && may("stock.adjust")) await act("stock_opening", { product: p.id, pack, cartons: r.have, loose: 0 });
      }
      lines.push({ product: p.id, pack, cartons: r.cartons, loose: 0 });
    }
    const id = await act<string | { id: string }>("dispatch_create", { customer: await partner("customer", customers, who), lines });
    const dispatch = typeof id === "string" ? id : id.id;
    if (may("dispatch.authorise")) await act("dispatch_authorise", { dispatch });
    else await act("dispatch_ask_owner", { dispatch });
    refresh();
    onClose();
  };
  return (
    <Sheet title="Goods are going out" onClose={onClose}>
      <Field name="To whom?">
        <In value={who} onText={setWho} list="who" placeholder="Name of the shop" autoFocus />
      </Field>
      <datalist id="who">{customers?.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      <datalist id="what">{products?.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      {rows.map((r, i) => {
        const p = known(products, r.name);
        return (
          <div key={i} className="stack">
            <div className="row">
              <span className="grow">
                <Field name={i ? "And what else?" : "What?"}>
                  <In value={r.name} onText={(name) => put(i, { name })} list="what" placeholder="Name of the product" />
                </Field>
              </span>
              {rows.length > 1 && <B look="quiet" icon={Trash2} aria-label="Take this line away" run={() => setRows(rows.filter((_, n) => n !== i))} />}
            </div>
            {r.name.trim() && products && !p && (
              <div className="fields">
                <Field name="Pieces in one carton" hint="This product is new here">
                  <NumIn value={r.pack} onNum={(pack) => put(i, { pack })} least={1} />
                </Field>
                <Field name="Cartons you have now" hint="So that the stock can go down">
                  <NumIn value={r.have} onNum={(have) => put(i, { have })} />
                </Field>
              </div>
            )}
            <Stepper name="Cartons" value={r.cartons} least={1} onNum={(cartons) => put(i, { cartons })} />
          </div>
        );
      })}
      <B look="quiet" run={() => setRows([...rows, { name: "", cartons: 1, pack: 12, have: null }])}>
        One more product
      </B>
      <B look="go" wide icon={Check} disabled={!good} run={save} done={may("dispatch.authorise") ? "Approved. The camera counts along." : "Sent to the owner"}>
        {may("dispatch.authorise") ? "Approve" : "Ask the owner"}
      </B>
    </Sheet>
  );
}

export function InNow({ onClose }: { onClose: () => void }) {
  const { data: suppliers } = useData<{ id: string; name: string }[]>("/api/suppliers");
  const [who, setWho] = useState("");
  const [vehicle, setVehicle] = useState("");
  return (
    <Sheet title="Goods are arriving" onClose={onClose}>
      <Field name="From whom?">
        <In value={who} onText={setWho} list="from" placeholder="Name of the supplier" autoFocus />
      </Field>
      <datalist id="from">{suppliers?.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      <Field name="Vehicle" hint="Number plate or bilty number, if you like">
        <In value={vehicle} onText={setVehicle} />
      </Field>
      <B
        look="go"
        wide
        run={async () => {
          const id = await act<string | { id: string }>("receiving_open", { supplier: await partner("supplier", suppliers, who), vehicle: vehicle.trim() || null });
          refresh();
          onClose();
          go(`/in/${typeof id === "string" ? id : id.id}`);
        }}
      >
        Start counting
      </B>
    </Sheet>
  );
}

export interface OutPage {
  id: string;
  code: string;
  state: string;
  customer: string | null;
  lines: { product_id: string; product: string; label_cartons: boolean; pack_size: number; cartons: number; loose_pieces: number; pieces: number; in_stock: number }[];
  compare: { product_id: string; product: string; wanted: number; loaded: number; difference: number; pack_size: number | null; label_cartons: boolean }[];
  /** Not there for people who may not see what the cameras saw. */
  movements?: Carried[];
}

/** An approved dispatch while it is being carried out: approved here, seen by the camera there. */
export function RunningOut({ id }: { id: string }) {
  const may = useMay();
  const { data: d } = useData<OutPage>(`/api/out/${id}`);
  if (!d || (d.state !== "authorised" && d.state !== "loading")) return null;
  const approved = d.lines.reduce((a, l) => a + l.cartons, 0);
  const seen = d.movements
    ? d.movements.filter((m) => m.direction === "out" && m.verdict !== "no" && m.verdict !== "auto_no").reduce((a, m) => a + m.cartons, 0)
    : d.compare.reduce((a, c) => a + Math.floor(c.loaded / (c.pack_size || 1)), 0);
  const by = d.lines.every((l) => !l.label_cartons);
  const close = async () => {
    for (const l of d.lines) {
      const loaded = d.compare.find((c) => c.product_id === l.product_id)?.loaded ?? 0;
      if (loaded < l.pieces) await act("dispatch_load_count", { dispatch: d.id, product: l.product_id, pack: l.pack_size, cartons: l.cartons, loose: l.loose_pieces });
    }
    await act("dispatch_close", { dispatch: d.id });
    refresh();
  };
  return (
    <Card>
      <div className="row wrap">
        <span className="grow roomy">
          <A to={`/out/${d.id}`} className="link code">
            {d.code}
          </A>{" "}
          <b>{d.customer ?? "Without a name"}</b>
          <br />
          <span className="soft small">{d.lines.map((l) => `${num(l.cartons)} × ${l.product}`).join(", ")}</span>
        </span>
        <Status tone={seen > approved ? "warn" : seen === approved ? "good" : "plain"}>
          Approved {num(approved)} · {d.movements ? "seen out" : "loaded"} {num(seen)}
        </Status>
      </div>
      {approved <= 60 && (
        <div className="dots" style={{ marginTop: 12 }} aria-hidden>
          {Array.from({ length: Math.max(approved, Math.min(seen, approved + 20)) }, (_, i) => (
            <i key={i} className={i < Math.min(seen, approved) ? "done" : i >= approved ? "over" : ""} />
          ))}
        </div>
      )}
      {seen > approved && <p className="small" style={{ marginTop: 10 }}>{many(seen - approved, "carton", "cartons")} more than approved {d.movements ? "passed the camera" : "are loaded"}.</p>}
      {may("dispatch.close") && by && (
        <div className="row wrap" style={{ marginTop: 14 }}>
          <B small look="go" icon={PackageCheck} run={close} done="Closed. The stock went down.">
            {many(approved, "carton has", "cartons have")} left
          </B>
          <A to={`/out/${d.id}`} className="link small">
            A different number left
          </A>
        </div>
      )}
    </Card>
  );
}
