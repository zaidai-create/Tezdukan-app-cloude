import { Eye, Pause, Play, Radio } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Floor, useData, useLine, useNews } from "../lib/data.ts";
import { A } from "../lib/route.tsx";
import { clock, date, many, moment, num, t, today } from "../lib/say.ts";
import { cameraStatus, placeKind } from "../lib/words.ts";
import { B, Load, Note, Sheet } from "./bits.tsx";
import { boxUnit, type Day, type Eye as Camera, Hall, hallAt, middle, type Point, type Spot, type Trip, useReplay, type Walker } from "./hall.tsx";
import type { Carried, Happening } from "./rows.tsx";

export interface Plan {
  zones: { id: string; name: string; kind: string; floor: Point[] | null; place_tag: number | null; labelled: number; open: number; usual: number; products: { product: string; cartons: number }[]; seen: { cartons: number; at: string } | null }[];
  cameras: (Camera & { is_gate: boolean })[];
  counting: boolean;
}
export const spotsOf = (plan: Plan): Spot[] => plan.zones.map((z) => ({ id: z.id, name: z.name, kind: z.kind, floor: z.floor, cartons: z.labelled + z.usual, open: z.open }));

/** The hall right now. New movements draw a line from where to where. With `day` it shows a past day instead. */
export function LiveHall({ feed, day }: { feed?: (Happening | Carried)[]; day?: string }) {
  const { data: plan, error } = useData<Plan>("/api/map");
  const [eyes, setEyes] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  const [past, setPast] = useState<string | null>(day ?? null);
  useEffect(() => setPast(day ?? null), [day]);
  const spots = useMemo(() => (plan ? spotsOf(plan) : []), [plan]);
  const live = useWalkers(spots);
  const trips = useNewTrips(spots, feed);
  const good = useLine();
  const { data: story } = useData<Day>(past ? `/api/replay/${past}` : null);
  const film = useReplay(story);
  const then = useMemo(() => (past && story ? hallAt(story, spots, film.now) : null), [past, story, spots, film.now]);
  const cameras = useMemo(() => plan?.cameras.map((c) => (then ? { ...c, status: then.blind.has(c.id) ? "offline" : "ok" } : c)) ?? [], [plan, then]);
  const started = useRef<string | null>(null);
  useEffect(() => {
    // The replay starts by itself once its day is there.
    if (past && story && started.current !== past) {
      started.current = past;
      film.play();
    }
  }, [past, story, film]);
  const pick = useCallback((id: string) => setPlace(id), []);

  if (!plan) return error ? <Load path="/api/map">{() => null}</Load> : <div className="hall-blank" aria-busy="true" />;
  if (!spots.some((s) => s.floor))
    return (
      <Note>
        <b>{t("There is no plan of the warehouse yet.", "گودام کا نقشہ ابھی نہیں بنا۔")}</b> {t("Draw the places once and you see here where everything is.", "ایک بار جگہیں بنا دیں، پھر یہاں سب کچھ نظر آئے گا۔")}{" "}
        <A to="/map" className="link">
          {t("Draw the plan", "نقشہ بنائیں")}
        </A>
      </Note>
    );
  const blind = plan.cameras.filter((c) => c.status !== "ok");
  const chosen = plan.zones.find((z) => z.id === place);
  return (
    <section className="hall-card">
      <Hall spots={spots} eyes={eyes ? cameras : cameras.filter((c) => c.status !== "ok")} walkers={then ? then.walkers : live.walkers} trips={then ? then.trips : trips} crowd={then ? {} : live.crowd} onSpot={pick} chosen={place}>
        <div className="hall-tools">
          {then ? (
            <span className="hall-clock big n">{clock(film.now)}</span>
          ) : (
            <span className={`live-dot${good ? "" : " off"}`}>
              <i aria-hidden />
              {good ? (live.people ? many(live.people, "person moving", "people moving", "لوگ حرکت میں") : t("Live", "براہ راست")) : t("Not connected", "رابطہ نہیں")}
            </span>
          )}
          <span className="row">
            <B small icon={Eye} aria-label={t("What cameras see", "کیمروں کی نظر")} aria-pressed={eyes} look={eyes ? "go" : undefined} run={() => setEyes(!eyes)}>
              <span className="wide-only">{t("What cameras see", "کیمروں کی نظر")}</span>
            </B>
            {!day && (
              <B
                small
                icon={past ? Radio : Play}
                aria-label={past ? t("Live", "براہ راست") : t("Play the day", "پورا دن چلائیں")}
                run={() => {
                  started.current = null;
                  film.pause();
                  setPast(past ? null : today());
                }}
              >
                <span className="wide-only">{past ? t("Live", "براہ راست") : t("Play the day", "پورا دن چلائیں")}</span>
              </B>
            )}
          </span>
        </div>
      </Hall>
      {past && story && (
        <div className="replay">
          <B small icon={film.running ? Pause : Play} look="go" run={film.running ? film.pause : film.play} aria-label={film.running ? t("Stop", "روکیں") : t("Play", "چلائیں")} />
          <span className="grow stack tight">
            <Ribbon day={story} first={film.first} last={film.last} />
            <input type="range" min={film.first} max={film.last} step={30_000} value={film.now} onChange={(e) => film.seek(Number(e.target.value))} aria-label={t("Time of day", "دن کا وقت")} aria-valuetext={clock(film.now)} />
            <span className="small cut" dir="auto">
              {lastRecord(story, film.now)}
            </span>
          </span>
        </div>
      )}
      <p className="hall-foot small soft">
        {t(`1 box = ${num(boxUnit(spots))} cartons on record.`, `1 ڈبہ = ریکارڈ کے ${num(boxUnit(spots))} کارٹن۔`)}{" "}
        {plan.counting && t("Numbers are hidden while you count.", "گنتی کے دوران اعداد چھپے ہیں۔")} {then ? t("People stand roughly where they were.", "لوگ تقریباً اسی جگہ دکھائے گئے ہیں جہاں وہ تھے۔") : t("People are shown without names.", "لوگ بغیر نام کے دکھائے جاتے ہیں۔")}{" "}
        {!then && blind.length > 0 && (
          <A to="/cameras" className="link">
            {blind.map((c) => `${c.name}: ${cameraStatus(c.status).text}`).join(", ")}
          </A>
        )}
      </p>
      {chosen && <PlaceSheet of={chosen} onClose={() => setPlace(null)} />}
    </section>
  );
}

const lastRecord = (day: Day, now: number) => {
  let found = "";
  for (const r of day.records) {
    if (Date.parse(r.at) > now) break;
    found = `${clock(r.at)}  ${r.text}`;
  }
  return found || `${date(day.to)}`;
};

/** When something happened, as small bars above the slider. */
function Ribbon({ day, first, last }: { day: Day; first: number; last: number }) {
  const bars = useMemo(() => {
    const n = 96;
    const out = Array.from({ length: n }, () => 0);
    for (const x of [...day.moves, ...day.records]) {
      const i = Math.floor(((Date.parse(x.at) - first) / Math.max(1, last - first)) * n);
      if (i >= 0 && i < n) out[i]++;
    }
    const most = Math.max(1, ...out);
    return out.map((v) => v / most);
  }, [day, first, last]);
  return (
    <svg className="ribbon" viewBox="0 0 96 10" preserveAspectRatio="none" aria-hidden="true">
      {bars.map((v, i) => v > 0 && <rect key={i} x={i + 0.12} width={0.76} y={10 - Math.max(1, v * 10)} height={Math.max(1, v * 10)} />)}
    </svg>
  );
}

function useWalkers(spots: Spot[]) {
  const [floor, setFloor] = useState<Floor | null>(null);
  const fade = useRef(0);
  useNews("floor", (f) => {
    setFloor(f);
    clearTimeout(fade.current);
    fade.current = window.setTimeout(() => setFloor(null), 8000);
  });
  useEffect(() => () => clearTimeout(fade.current), []);
  return useMemo(() => {
    const walkers: Walker[] = [];
    const placed = new Map<string, number>();
    for (const p of floor?.people ?? []) {
      walkers.push({ key: String(p.id), x: p.x, y: p.y, carry: p.carry });
      if (p.zone) placed.set(p.zone, (placed.get(p.zone) ?? 0) + 1);
    }
    // A camera without a plan of its floor knows the place, not the spot.
    const crowd: Record<string, number> = {};
    for (const z of floor?.places ?? []) {
      const more = z.people - (placed.get(z.zone) ?? 0);
      if (more > 0 && spots.some((s) => s.id === z.zone)) crowd[z.zone] = more;
    }
    return { walkers, crowd, people: walkers.length + Object.values(crowd).reduce((a, b) => a + b, 0) };
  }, [floor, spots]);
}

/** Movements that arrived since the page was opened are drawn for a few seconds. */
function useNewTrips(spots: Spot[], feed: (Happening | Carried)[] | undefined): Trip[] {
  const known = useRef<Set<string> | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  useEffect(() => {
    if (!feed) return;
    const seen = feed.filter((f): f is Carried => f.type === "movement");
    if (!known.current) {
      known.current = new Set(seen.map((m) => m.id));
      return;
    }
    const gate = spots.find((s) => s.kind === "gate" && s.floor);
    const find = (name: string | null) => spots.find((s) => s.name === name && s.floor) ?? null;
    const add: Trip[] = [];
    for (const m of seen) {
      if (known.current.has(m.id)) continue;
      known.current.add(m.id);
      const from = find(m.from_zone) ?? (m.direction === "in" ? gate : null);
      const to = find(m.to_zone) ?? (m.direction === "out" ? gate : null);
      if (from?.floor && to?.floor) add.push({ key: m.id, from: middle(from.floor), to: middle(to.floor), way: m.direction });
    }
    if (!add.length) return;
    setTrips((old) => [...old, ...add]);
    const keys = new Set(add.map((a) => a.key));
    window.setTimeout(() => setTrips((old) => old.filter((x) => !keys.has(x.key))), 9000);
  }, [feed, spots]);
  return trips;
}

function PlaceSheet({ of: z, onClose }: { of: Plan["zones"][number]; onClose: () => void }) {
  const all = z.labelled + z.usual;
  return (
    <Sheet title={z.name} onClose={onClose}>
      <p className="soft">{placeKind(z.kind)}</p>
      <div className="label">
        <div className="cells">
          <div className="cell">
            <span className="name">{t("Cartons on record", "ریکارڈ میں کارٹن")}</span>
            <span className="value big">{num(all)}</span>
          </div>
          {z.seen && (
            <div className="cell">
              <span className="name">{t("In view of the camera", "کیمرے کو نظر آتے")}</span>
              <span>
                <span className="value big">{num(z.seen.cartons)}</span>
                <span className="under"> {moment(z.seen.at)}</span>
              </span>
            </div>
          )}
          {z.open > 0 && (
            <div className="cell">
              <span className="name">{t("Open cartons", "کھلے کارٹن")}</span>
              <span className="value big">{num(z.open)}</span>
            </div>
          )}
        </div>
      </div>
      {z.seen && <p className="small soft">{t("The camera counts only what it can see from its side. Its number is a hint, never the stock.", "کیمرا صرف وہی گنتا ہے جو اسے سامنے نظر آئے۔ اس کی گنتی اشارہ ہے، اسٹاک نہیں۔")}</p>}
      {z.products.length > 0 && (
        <ul className="stack tight">
          {z.products.map((p) => (
            <li key={p.product} className="row">
              <span className="grow">{p.product}</span>
              <b className="n">{num(p.cartons)}</b>
            </li>
          ))}
        </ul>
      )}
      {z.usual > 0 && <p className="small soft">{t(`${num(z.usual)} of them have no label; this is their usual place.`, `ان میں سے ${num(z.usual)} پر لیبل نہیں؛ یہ ان کی عام جگہ ہے۔`)}</p>}
      <div className="row wrap">
        <A to={`/stock?place=${z.id}`} className="b">
          {t("Cartons here", "یہاں کے کارٹن")}
        </A>
      </div>
    </Sheet>
  );
}
