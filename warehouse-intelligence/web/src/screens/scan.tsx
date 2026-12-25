/** For the people who work in the hall: point the phone at a label, and the one thing that comes next is done.
 *  What they do here is written down under their own name; what may leave was approved before. */
import { Boxes, Camera, Check, ClipboardCheck, Keyboard, MapPin, PackageCheck, PackageOpen, PackagePlus, ScanLine, Search, Tag as TagIcon, TriangleAlert, Truck } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { act, get, Refused, send } from "../lib/api.ts";
import { refresh, useData } from "../lib/data.ts";
import { useMay } from "../lib/me.tsx";
import { A, go, useRoute, useTitle } from "../lib/route.tsx";
import { many, num } from "../lib/say.ts";
import { cartonState } from "../lib/words.ts";
import { B, BA, Card, Chips, complain, Empty, Field, Head, In, type Icon, L, Load, NumIn, Pick, say, Status, Stepper } from "../ui/bits.tsx";
import type { OutPage } from "./quick.tsx";

interface Carton {
  type: "carton";
  code: string;
  state: string;
  product_id: string;
  product: string;
  brand: string | null;
  pack_size: number;
  pieces: number;
  place_id: string | null;
  place: string | null;
}
type Found = Carton | { type: "label"; code: string; void: boolean } | { type: "zone"; id: string; name: string } | { type: "product"; id: string; name: string } | { type: "unknown"; text: string } | { type: "nothing" };
type Job = "look" | "move" | "load" | "label";
interface Place {
  id: string;
  name: string;
  active: boolean;
}
interface Open {
  id: string;
  code: string;
  state: string;
  customer?: string | null;
  supplier?: string | null;
}
interface Product {
  id: string;
  name: string;
  brand: string | null;
  pieces_per_carton: number | null;
  label_cartons: boolean;
}

export function ScanScreen() {
  useTitle("Scan");
  const may = useMay();
  const { query } = useRoute();
  const [job, setJob] = useState<Job>(query.has("out") ? "load" : query.has("in") ? "label" : query.has("to") ? "move" : "look");
  const [found, setFound] = useState<Found | null>(null);
  const [done, setDone] = useState<{ code: string; text: string; good: boolean }[]>([]);
  const [to, setTo] = useState(query.get("to") ?? "");
  const [out, setOut] = useState(query.get("out") ?? "");
  const [load, setLoad] = useState(query.get("in") ?? "");
  const [what, setWhat] = useState<{ product: string; pack: number | null }>({ product: query.get("product") ?? "", pack: null });
  const { data: places } = useData<Place[]>("/api/places");
  const { data: outs } = useData<Open[]>(may("dispatch.load") ? "/api/out" : null);
  const { data: ins } = useData<Open[]>(may("receiving.count") ? "/api/in" : null);
  const { data: products } = useData<Product[]>("/api/products");
  const leaving = (outs ?? []).filter((o) => o.state === "authorised" || o.state === "loading");
  const coming = (ins ?? []).filter((o) => o.state === "open");
  const product = products?.find((p) => p.id === what.product);
  const pack = what.pack ?? product?.pieces_per_carton ?? null;
  const zone = places?.find((p) => p.id === to);

  const note = (code: string, text: string, good = true) => setDone((d) => [{ code, text, good }, ...d.filter((x) => x.code !== code)].slice(0, 30));
  /** One label was read. In a running job the work is done at once, and can be taken back. */
  const read = useCallback(
    async (f: Found) => {
      navigator.vibrate?.(60);
      if (job === "move" && f.type === "zone") return setTo(f.id);
      const undo = (name: string, values: Record<string, unknown>, code: string) => ({
        label: "Undo",
        run: () =>
          act(name, values).then(() => {
            setDone((d) => d.filter((x) => x.code !== code));
            refresh();
          }),
      });
      try {
        if (job === "move" && zone && f.type === "carton") {
          await act("carton_move_to", { code: f.code, zone: zone.id });
          note(f.code, `${f.product}, now at ${zone.name}`);
          say(`${f.code} is at ${zone.name}`, f.place_id ? { undo: undo("carton_move_to", { code: f.code, zone: f.place_id }, f.code) } : {});
          return refresh();
        }
        if (job === "load" && out && f.type === "carton") {
          await act("dispatch_load_carton", { dispatch: out, code: f.code });
          note(f.code, `${f.product}, loaded`);
          say(`${f.code} is loaded`, { undo: undo("dispatch_unload_carton", { dispatch: out, code: f.code }, f.code) });
          return refresh();
        }
        if (job === "label" && what.product && pack && f.type === "label" && !f.void) {
          await (load ? act("receiving_label", { receiving: load, code: f.code, product: what.product, pack, zone: to || null }) : act("carton_label", { code: f.code, product: what.product, pack, zone: to || null }));
          note(f.code, `${product?.name ?? ""}, ${num(pack)} pieces`);
          say(`${f.code} belongs to this carton now`, load ? { undo: undo("receiving_unlabel", { receiving: load, code: f.code }, f.code) } : {});
          return refresh();
        }
      } catch (e) {
        navigator.vibrate?.([80, 60, 80]);
        if (f.type === "carton" || f.type === "label") note(f.code, e instanceof Refused ? e.message : "This did not work", false);
        return complain(e);
      }
      setFound(f);
    },
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [job, zone, out, load, what.product, pack],
  );
  const ready = job === "look" || (job === "move" && !!zone) || (job === "load" && !!out) || (job === "label" && !!what.product && !!pack);
  const jobs = [
    { value: "look" as Job, label: "What is it?" },
    ...(may("carton.move") ? [{ value: "move" as Job, label: "Put here" }] : []),
    ...(may("dispatch.load") ? [{ value: "load" as Job, label: "Load", count: leaving.length }] : []),
    ...(may("carton.label") ? [{ value: "label" as Job, label: "New label" }] : []),
  ];
  const hint = { look: "Point at a carton label, a place sign or a barcode", move: zone ? `Every carton you scan is at ${zone.name}` : "Scan the sign of the place, or choose it", load: "Every carton you scan is loaded", label: "Every new label you scan is on a carton of this product" }[job];

  return (
    <div className="page slim">
      <Chips
        name="What do you want to do?"
        value={job}
        onPick={(j) => {
          setJob(j);
          setFound(null);
          setDone([]);
        }}
        of={jobs}
      />
      {job === "move" && <Pick aria-label="Which place" value={to} onPick={setTo} empty="Which place?" of={(places ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))} />}
      {job === "load" &&
        (outs && !leaving.length ? (
          <Empty title="Nothing is approved to leave" icon={Truck}>
            As soon as the owner approves a dispatch, it stands here.
          </Empty>
        ) : (
          <Pick aria-label="Which dispatch" value={out} onPick={setOut} empty="Which dispatch?" of={leaving.map((o) => ({ value: o.id, label: `${o.code} ${o.customer ?? ""}` }))} />
        ))}
      {job === "label" && (
        <>
          <Pick aria-label="Which delivery" value={load} onPick={setLoad} empty="Goods that are already in stock" of={coming.map((o) => ({ value: o.id, label: `Just arrived: ${o.supplier ?? ""} ${o.code}` }))} />
          <div className="fields">
            <Pick aria-label="Which product" value={what.product} onPick={(id) => setWhat({ product: id, pack: null })} empty="Which product?" of={(products ?? []).map((p) => ({ value: p.id, label: [p.name, p.brand].filter(Boolean).join(" ") }))} />
            <NumIn aria-label="Pieces in one carton" placeholder="Pieces in one carton" value={pack} least={1} onNum={(n) => setWhat({ ...what, pack: n })} />
          </div>
        </>
      )}
      {ready && (job !== "load" || leaving.length > 0) && <Reader hint={hint} stop={!!found} onRead={read} />}
      {job === "load" && out && <Loading id={out} />}
      {found && <What of={found} again={() => setFound(null)} />}
      {done.length > 0 && (
        <Card title={`${many(done.filter((d) => d.good).length, "carton", "cartons")} in this round`} flush>
          <div className="list">
            {done.map((d) => (
              <div key={d.code} className="line">
                {d.good ? <Check size={19} color="var(--good)" aria-hidden /> : <TriangleAlert size={19} color="var(--warn)" aria-hidden />}
                <L>{d.code}</L>
                <span className="grow small soft">{d.text}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

const canLook = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

/** The phone's camera. Pictures go to the godown's computer about twice a second; it reads the labels. Where the
 *  browser gives no live camera (an address without https), a photo does the same. */
function Reader({ hint, stop, onRead }: { hint: string; stop: boolean; onRead: (f: Found) => Promise<unknown> }) {
  const glass = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "on" | "none">(canLook() ? "starting" : "none");
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const live = useRef({ stop, onRead });
  live.current = { stop, onRead };
  useEffect(() => {
    if (!canLook()) return;
    let over = false;
    let stream: MediaStream | null = null;
    const last = { code: "", at: 0 };
    const paper = document.createElement("canvas");
    const look = async () => {
      const v = glass.current;
      if (!v || v.readyState < 2 || live.current.stop || document.hidden) return;
      const k = Math.min(1, 1440 / Math.max(v.videoWidth, v.videoHeight, 1));
      paper.width = Math.round(v.videoWidth * k);
      paper.height = Math.round(v.videoHeight * k);
      paper.getContext("2d")?.drawImage(v, 0, 0, paper.width, paper.height);
      const photo = await new Promise<Blob | null>((r) => paper.toBlob(r, "image/jpeg", 0.8));
      if (!photo || over) return;
      const f = await ask(photo, true);
      if (f.type === "nothing" || over || live.current.stop) return;
      const code = "code" in f ? f.code : "id" in f ? f.id : "";
      // The label stays in front of the camera for a while. It counts once.
      const same = code === last.code && Date.now() - last.at < 4000;
      last.code = code;
      last.at = Date.now();
      if (!same) await live.current.onRead(f);
    };
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      } catch {
        return setState("none");
      }
      if (over || !glass.current) return stream.getTracks().forEach((t) => t.stop());
      glass.current.srcObject = stream;
      await glass.current.play().catch(() => {});
      setState("on");
      while (!over) {
        await look().catch(() => {});
        await new Promise((r) => setTimeout(r, 350));
      }
    })();
    return () => {
      over = true;
      for (const t of stream?.getTracks() ?? []) t.stop();
    };
  }, []);
  return (
    <section className="stack">
      <div className="live scan-view" hidden={state === "none"}>
        <video ref={glass} muted playsInline />
        <span className="scan-frame" aria-hidden />
        <div className="live-foot">
          <span className="pane">
            <ScanLine size={16} aria-hidden /> {hint}
          </span>
        </div>
      </div>
      {state === "none" && <p className="soft">{hint}. This page cannot use the camera live here, so take a photo of the label.</p>}
      <div className="row wrap">
        {state === "none" && (
          <label className="b go">
            <Camera size={20} aria-hidden /> Take a photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void ask(file, false).then(onRead).catch(complain);
              }}
            />
          </label>
        )}
        <B look="quiet" icon={Keyboard} run={() => setTyping(!typing)}>
          Type the number
        </B>
      </div>
      {typing && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim())
              void get<Found>(`/api/code?text=${encodeURIComponent(text.trim())}`)
                .then((f) => (f.type === "unknown" ? say("This number is not known here.", { bad: true }) : (setText(""), onRead(f))))
                .catch(complain);
          }}
        >
          <span className="grow">
            <In value={text} onText={setText} placeholder="C-000123-4" aria-label="Number on the label" autoFocus dir="ltr" />
          </span>
          <button type="submit" className="b go">
            Go
          </button>
        </form>
      )}
    </section>
  );
}

function ask(photo: Blob, looking: boolean): Promise<Found> {
  const form = new FormData();
  form.append("file", photo, "label.jpg");
  return send("POST", `/api/scan${looking ? "?looking=true" : ""}`, form);
}

/** What was scanned, and what can be done with it. */
function What({ of: f, again }: { of: Found; again: () => void }) {
  const next = (
    <B icon={ScanLine} run={again}>
      Scan the next one
    </B>
  );
  if (f.type === "carton") return <CartonDo key={f.code} of={f} next={next} again={again} />;
  if (f.type === "label")
    return (
      <Result icon={TagIcon} title={f.code} text={f.void ? "This label was cancelled. Take it off." : "A new label. It is not on a carton yet: choose New label above, then the product."}>
        {next}
      </Result>
    );
  if (f.type === "zone")
    return (
      <Result icon={MapPin} title={f.name} text="The sign of a place">
        <BA to={`/stock?place=${f.id}`} look="go" icon={Boxes}>
          What stands here
        </BA>
        {next}
      </Result>
    );
  if (f.type === "product")
    return (
      <Result icon={Boxes} title={f.name} text="A barcode of this product">
        <BA to={`/stock/${f.id}`} look="go" icon={Search}>
          Open the product
        </BA>
        {next}
      </Result>
    );
  return (
    <Result icon={TriangleAlert} title="Not known here" text="This code belongs to nothing in this godown.">
      {next}
    </Result>
  );
}

const Result = ({ icon: I, title, text, children }: { icon: Icon; title: string; text: string; children: React.ReactNode }) => (
  <Card>
    <div className="row">
      <span className="sign">
        <I size={18} aria-hidden />
      </span>
      <span className="grow">
        <b>{title}</b>
        <br />
        <span className="soft small">{text}</span>
      </span>
    </div>
    <div className="row wrap" style={{ marginTop: 14 }}>
      {children}
    </div>
  </Card>
);

function CartonDo({ of: c, next, again }: { of: Carton; next: React.ReactNode; again: () => void }) {
  const may = useMay();
  const [take, setTake] = useState<number | null>(null);
  const s = cartonState(c.state);
  const finish = () => {
    refresh();
    again();
  };
  return (
    <Card>
      <div className="row wrap">
        <span className="grow">
          <b style={{ fontSize: 18 }}>{c.product}</b>
          <br />
          <span className="soft small">
            <L>{c.code}</L> · {c.place ?? "place not known"}
          </span>
        </span>
        <Status tone={s.tone} icon={s.icon}>
          {s.text}
        </Status>
      </div>
      <p style={{ marginTop: 10 }}>
        <b className="big">{num(c.pieces)}</b> <span className="soft">of {many(c.pack_size, "piece", "pieces")}</span>
      </p>
      {take !== null && (
        <div className="stack" style={{ marginTop: 12 }}>
          <Field name="How many pieces do you take out?">
            <Stepper name="Pieces" value={take} least={1} most={c.pieces} onNum={setTake} />
          </Field>
          <B look="go" wide icon={Check} run={() => act("carton_take", { code: c.code, pieces: take }).then(finish)} done={`${many(take, "piece", "pieces")} taken out`}>
            {many(take, "piece", "pieces")} out
          </B>
        </div>
      )}
      <div className="row wrap" style={{ marginTop: 14 }}>
        {c.state === "sealed" && may("carton.open") && (
          <B icon={PackageOpen} run={() => act("carton_open", { code: c.code }).then(finish)} done="Opened">
            I open it
          </B>
        )}
        {c.state === "open" && c.pieces > 0 && take === null && may("carton.take") && (
          <B look="go" icon={PackageOpen} run={() => setTake(1)}>
            Take pieces out
          </B>
        )}
        {next}
        <A to={`/carton/${encodeURIComponent(c.code)}`} className="link small">
          Its whole story
        </A>
      </div>
    </Card>
  );
}

/** How far the loading is. */
function Loading({ id }: { id: string }) {
  const may = useMay();
  return (
    <Load<OutPage> path={`/api/out/${id}`} lines={2}>
      {(d) => (
        <Card title={d.customer ?? d.code} more={<L>{d.code}</L>} flush>
          <div className="list">
            {d.compare.map((l) => {
              const left = l.wanted - l.loaded;
              return (
                <div key={l.product_id} className="line">
                  <span className="grow">
                    <b>{l.product}</b>
                  </span>
                  <Status tone={left === 0 ? "good" : left < 0 ? "warn" : "plain"} icon={left === 0 ? Check : undefined}>
                    {inPacks(l.loaded, l.pack_size)} of {inPacks(l.wanted, l.pack_size)}
                  </Status>
                </div>
              );
            })}
          </div>
          {may("dispatch.close") && d.compare.every((l) => l.loaded === l.wanted) && (
            <div className="card-foot">
              <B
                look="go"
                wide
                icon={PackageCheck}
                done="Closed. The stock went down."
                run={async () => {
                  await act("dispatch_close", { dispatch: d.id });
                  refresh();
                  go("/out");
                }}
              >
                All is loaded, it leaves
              </B>
            </div>
          )}
        </Card>
      )}
    </Load>
  );
}
const inPacks = (pieces: number, pack: number | null) => (pack && pieces % pack === 0 ? num(pieces / pack) : `${num(pieces)} pieces`);

// --- counting ---------------------------------------------------------------------------------------------------------

interface Count {
  id: string;
  state: string;
  account: string;
  pack_size: number | null;
  product_id: string;
  product: string;
  carton: string | null;
  place: string | null;
  counted: number | null;
  expected: number | null;
}

/** What should be counted today. Nobody is told what the record expects, so that the count means something. */
export function CountScreen() {
  useTitle("Count");
  return (
    <div className="page slim">
      <Head title="Count" under="Count what you see. The number in the record is not shown, so your count is honest." />
      <Load<Count[]> path="/api/counts">
        {(all) => {
          const open = all.filter((c) => c.state === "asked");
          const off = all.filter((c) => c.state === "counted");
          return (
            <>
              {open.length ? open.map((c) => <CountOne key={c.id} of={c} />) : <Empty title="Nothing to count now" icon={ClipboardCheck} />}
              {off.length > 0 && (
                <Card title="Counted, and different from the record" flush>
                  <div className="list">
                    {off.map((c) => (
                      <A key={c.id} to={`/stock/${c.product_id}`}>
                        <span className="grow">
                          <b>{c.product}</b> {c.carton && <L>{c.carton}</L>}
                        </span>
                        <Status tone="warn">
                          {num(c.counted)} counted, {num(c.expected)} in the record
                        </Status>
                      </A>
                    ))}
                  </div>
                </Card>
              )}
            </>
          );
        }}
      </Load>
    </div>
  );
}

function CountOne({ of: c }: { of: Count }) {
  const [n, setN] = useState<number | null>(null);
  const whole = c.account === "bulk" && !!c.pack_size;
  return (
    <Card>
      <div className="row">
        <span className="sign">{c.carton ? <PackageOpen size={18} aria-hidden /> : <PackagePlus size={18} aria-hidden />}</span>
        <span className="grow">
          <b>{c.product}</b>
          <br />
          <span className="soft small">
            {c.carton ? (
              <>
                Pieces inside <L>{c.carton}</L>
              </>
            ) : whole ? (
              `Full cartons of ${num(c.pack_size)}`
            ) : (
              "Loose pieces"
            )}
            {c.place && `, ${c.place}`}
          </span>
        </span>
      </div>
      <div className="row wrap" style={{ marginTop: 14 }}>
        <Stepper name={whole ? "Cartons" : "Pieces"} value={n ?? 0} onNum={setN} />
        <B
          look="go"
          icon={Check}
          disabled={n === null}
          done="Thank you. Your count is written down."
          run={async () => {
            await act("count_enter", { count: c.id, pieces: (n ?? 0) * (whole ? (c.pack_size ?? 1) : 1) });
            refresh();
          }}
        >
          {many(n ?? 0, whole ? "carton" : "piece", whole ? "cartons" : "pieces")} counted
        </B>
      </div>
      {n === null && (
        <button type="button" className="link small" style={{ marginTop: 10 }} onClick={() => setN(0)}>
          There is nothing
        </button>
      )}
    </Card>
  );
}
