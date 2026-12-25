/** The warehouse as a small model: places, cartons, what the cameras can see, and who moves right now. */
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { num } from "../lib/say.ts";

export type Point = [number, number];
export interface Spot {
  id: string;
  name: string;
  kind: string;
  floor: Point[] | null;
  /** Cartons that the records place here. */
  cartons: number;
  open: number;
}
export interface Eye {
  id: string;
  name: string;
  status: string;
  area: Point[] | null;
}
export interface Walker {
  key: string;
  x: number;
  y: number;
  carry: boolean;
}
export interface Trip {
  key: string;
  from: Point;
  to: Point;
  way: "in" | "out" | "inside";
}

const COS = Math.cos(Math.PI / 6);
const LEVELS = 3;
/** How large one drawn box is, in metres: smaller in a small hall, so that a small heap still looks like one. */
function boxSize(floors: Point[][]): number {
  const all = floors.flat();
  const long = (n: 0 | 1) => Math.max(...all.map((p) => p[n])) - Math.min(...all.map((p) => p[n]));
  return all.length ? Math.min(0.94, Math.max(0.52, Math.max(long(0), long(1)) * 0.045)) : 0.94;
}
const gapOf = (box: number) => box * 0.1;
const tallOf = (box: number) => box * 0.77;

export const middle = (floor: Point[]): Point => {
  const xs = floor.map((p) => p[0]);
  const ys = floor.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const inside = ([x, y]: Point, shape: Point[]) => {
  let hit = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [xi, yi] = shape[i];
    const [xj, yj] = shape[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

/** Where boxes can stand in a place, back to front. */
function pitches(floor: Point[], box: number): Point[] {
  const xs = floor.map((p) => p[0]);
  const ys = floor.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const gap = gapOf(box);
  const step = box + gap;
  const nx = Math.max(1, Math.floor((x1 - x0 - box * 0.27) / step));
  const ny = Math.max(1, Math.floor((y1 - y0 - box * 0.27) / step));
  const [sx, sy] = [x0 + (x1 - x0 - nx * step + gap) / 2, y0 + (y1 - y0 - ny * step + gap) / 2];
  const out: Point[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out.push([sx + i * step, sy + j * step]);
  const free = out.filter(([x, y]) => inside([x + box / 2, y + box / 2], floor));
  return free.length ? free : [middle(floor).map((v) => v - box / 2) as Point];
}

const UNITS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];
/** One drawn box stands for this many cartons, so that the fullest place still fits. */
export function boxUnit(spots: Spot[]): number {
  const placed = spots.filter((s) => s.floor);
  const box = boxSize(placed.map((s) => s.floor as Point[]));
  const room = placed.map((s) => ({ n: s.cartons, fits: Math.min(48, pitches(s.floor as Point[], box).length * LEVELS) }));
  return UNITS.find((u) => room.every((r) => Math.ceil(r.n / u) <= r.fits)) ?? 1000;
}

interface Geo {
  w: number;
  h: number;
  k: number;
  box: number;
  at: (x: number, y: number, z?: number) => Point;
  edge: [number, number, number, number];
}
function geometry(floors: Point[][], width: number): Geo {
  const pts = floors.flat();
  const box = boxSize(floors);
  const pad = box * 1.06;
  const x0 = Math.min(...pts.map((p) => p[0])) - pad;
  const x1 = Math.max(...pts.map((p) => p[0])) + pad;
  const y0 = Math.min(...pts.map((p) => p[1])) - pad;
  const y1 = Math.max(...pts.map((p) => p[1])) + pad;
  const side = 10;
  const k = (width - 2 * side) / ((x1 - x0 + y1 - y0) * COS);
  const top = 2.6 * k + 30;
  const at = (x: number, y: number, z = 0): Point => [side + (x - x0 + y1 - y) * COS * k, top + ((x - x0 + y - y0) / 2 - z) * k];
  return { w: width, h: top + ((x1 - x0 + y1 - y0) / 2 + 0.45) * k + 12, k, box, at, edge: [x0, y0, x1, y1] };
}
const poly = (pts: Point[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

function Box({ g, x, y, z, open }: { g: Geo; x: number; y: number; z: number; open: boolean }) {
  const [BOX, TALL] = [g.box, tallOf(g.box)];
  const [a, b, c, d] = [g.at(x, y, z + TALL), g.at(x + BOX, y, z + TALL), g.at(x + BOX, y + BOX, z + TALL), g.at(x, y + BOX, z + TALL)];
  const [c0, d0, b0] = [g.at(x + BOX, y + BOX, z), g.at(x, y + BOX, z), g.at(x + BOX, y, z)];
  const mid = (p: Point, q: Point): Point => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const [t0, t1] = [mid(a, d), mid(b, c)];
  const drop = mid(c, b);
  return (
    <g>
      <polygon className={open ? "box-in" : "box-top"} points={poly([a, b, c, d])} />
      <polygon className="box-left" points={poly([d, c, c0, d0])} />
      <polygon className="box-right" points={poly([b, c, c0, b0])} />
      {open ? <polyline className="box-lip" points={poly([d, a, b])} /> : <path className="box-tape" d={`M${poly([t0])}L${poly([t1])}L${drop[0].toFixed(1)},${(drop[1] + TALL * g.k * 0.34).toFixed(1)}`} />}
    </g>
  );
}

function Stack({ g, spot, unit }: { g: Geo; spot: Spot; unit: number }) {
  const places = pitches(spot.floor as Point[], g.box);
  const n = Math.min(Math.ceil(spot.cartons / unit), places.length * LEVELS);
  const open = Math.min(n, Math.ceil(spot.open / unit));
  const boxes = Array.from({ length: n }, (_, i) => ({ p: places[i % places.length], z: Math.floor(i / places.length), open: i >= n - open }));
  boxes.sort((a, b) => a.p[0] + a.p[1] - (b.p[0] + b.p[1]) || a.z - b.z);
  return (
    <>
      {boxes.map((b, i) => (
        <Box key={i} g={g} x={b.p[0]} y={b.p[1]} z={b.z * tallOf(g.box)} open={b.open} />
      ))}
    </>
  );
}

function Person({ g, who }: { g: Geo; who: Walker }) {
  const [x, y] = g.at(who.x, who.y);
  const s = Math.max(g.k * 1.75, 21) / 21; // 21 units tall
  return (
    <g className="walker" style={{ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` }}>
      <g transform={`scale(${s.toFixed(2)})`}>
        <ellipse cx="0" cy="0" rx="5.4" ry="2.6" className="shade" />
        <path className="body" d="M-3.6-1.2V-9.6a3.6 3.4 0 0 1 7.2 0V-1.2a1.5 1.5 0 0 1-3 .2V-5h-1.2v4a1.5 1.5 0 0 1-3-.2Z" />
        <path className="vest" d="M-3.6-9.6a3.6 3.4 0 0 1 7.2 0v3.8h-7.2z" />
        <circle className="body" cx="0" cy="-16.4" r="3" />
        {who.carry && (
          <g className="held">
            <path className="box-top" d="M-1-11.6l4.4-2 4.4 2-4.4 2z" />
            <path className="box-left" d="M-1-11.6l4.4 2v4.6l-4.4-2z" />
            <path className="box-right" d="M7.8-11.6l-4.4 2v4.6l4.4-2z" />
          </g>
        )}
      </g>
    </g>
  );
}

function Arc({ g, trip }: { g: Geo; trip: Trip }) {
  const same = Math.hypot(trip.from[0] - trip.to[0], trip.from[1] - trip.to[1]) < 0.5;
  const [a, b] = [g.at(trip.from[0] - (same ? 1 : 0), trip.from[1] + (same ? 1 : 0), 0.4), g.at(trip.to[0] + (same ? 1 : 0), trip.to[1] - (same ? 1 : 0), 0.4)];
  const far = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const c: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - far * 0.35 - g.k];
  return (
    <g className={`trip ${trip.way}`}>
      <path pathLength={1} d={`M${poly([a])}Q${poly([c])} ${poly([b])}`} />
      <circle cx={b[0]} cy={b[1]} r={5} />
    </g>
  );
}

function useWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(Math.floor(el.clientWidth));
    const seen = new ResizeObserver(() => setW(Math.floor(el.clientWidth)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [box, w] as const;
}

export function Hall({
  spots,
  eyes = [],
  walkers = [],
  trips = [],
  crowd = {},
  onSpot,
  chosen,
  boxes = true,
  children,
}: {
  spots: Spot[];
  eyes?: Eye[];
  walkers?: Walker[];
  trips?: Trip[];
  /** People in a place whose spot on the floor is not known. */
  crowd?: Record<string, number>;
  onSpot?: (id: string) => void;
  chosen?: string | null;
  boxes?: boolean;
  children?: ReactNode;
}) {
  const [box, width] = useWidth();
  const placed = useMemo(() => spots.filter((s) => s.floor && s.floor.length > 2), [spots]);
  const g = useMemo(() => (width && placed.length ? geometry(placed.map((s) => s.floor as Point[]), width) : null), [placed, width]);
  const unit = useMemo(() => boxUnit(placed), [placed]);

  const still = useMemo(() => {
    if (!g) return null;
    const [x0, y0, x1, y1] = g.edge;
    const seams: ReactNode[] = [];
    for (let x = Math.ceil(x0 / 4) * 4; x < x1; x += 4) if (x > x0) seams.push(<polyline key={`x${x}`} className="seam" points={poly([g.at(x, y0), g.at(x, y1)])} />);
    for (let y = Math.ceil(y0 / 4) * 4; y < y1; y += 4) if (y > y0) seams.push(<polyline key={`y${y}`} className="seam" points={poly([g.at(x0, y), g.at(x1, y)])} />);
    return (
      <>
        <polygon className="slab-left" points={poly([g.at(x0, y1), g.at(x1, y1), g.at(x1, y1, -0.4), g.at(x0, y1, -0.4)])} />
        <polygon className="slab-right" points={poly([g.at(x1, y1), g.at(x1, y0), g.at(x1, y0, -0.4), g.at(x1, y1, -0.4)])} />
        <polygon className="ground" points={poly([g.at(x0, y0), g.at(x1, y0), g.at(x1, y1), g.at(x0, y1)])} />
        {seams}
      </>
    );
  }, [g]);

  const order = useMemo(() => [...placed].sort((a, b) => sum(middle(a.floor as Point[])) - sum(middle(b.floor as Point[]))), [placed]);
  const goods = useMemo(() => {
    if (!g) return null;
    return order.map((s) => (
      <g key={s.id} className={`zone ${s.kind}${chosen === s.id ? " on" : ""}`} onClick={onSpot && (() => onSpot(s.id))}>
        <polygon className="area" points={poly((s.floor as Point[]).map(([x, y]) => g.at(x, y)))} />
        {s.kind === "gate" && <polygon className="stripes" points={poly((s.floor as Point[]).map(([x, y]) => g.at(x, y)))} />}
        {boxes && s.cartons > 0 && <Stack g={g} spot={s} unit={unit} />}
      </g>
    ));
  }, [g, order, unit, boxes, chosen, onSpot]);

  const plates = useMemo(() => (g ? spread(g, order, unit, boxes) : []), [g, order, unit, boxes]);

  return (
    <div className="hall" ref={box}>
      {g && (
        <>
          <svg viewBox={`0 0 ${g.w} ${g.h.toFixed(0)}`} height={g.h.toFixed(0)} aria-hidden="true">
            <defs>
              <pattern id="stripes" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="8" height="16" className="stripe" />
              </pattern>
            </defs>
            {still}
            {eyes.map((e) => e.area && <polygon key={e.id} className={`view${e.status === "ok" ? "" : " blind"}`} points={poly(e.area.map(([x, y]) => g.at(...hold(x, y, g.edge))))} />)}
            {goods}
            {trips.map((x) => (
              <Arc key={x.key} g={g} trip={x} />
            ))}
            {walkers.map((w) => (
              <Person key={w.key} g={g} who={w} />
            ))}
          </svg>
          {plates.map(({ s, x, y }) => {
            const people = crowd[s.id] ?? 0;
            const what = `${s.name}${s.cartons ? `, ${num(s.cartons)} ${"cartons"}` : ""}`;
            return (
              <button key={s.id} type="button" className={`plate${chosen === s.id ? " on" : ""}${g.k < 15 ? " tiny" : ""}`} style={{ left: x, top: y }} onClick={() => onSpot?.(s.id)} disabled={!onSpot} aria-label={what}>
                <span className="plate-name">{s.name}</span>
                {boxes && s.cartons > 0 && <b className="big">{num(s.cartons)}</b>}
                {people > 0 && <span className="plate-people">{num(people)}</span>}
              </button>
            );
          })}
        </>
      )}
      {!g && <div className="hall-blank" />}
      {children}
    </div>
  );
}
const sum = (p: Point) => p[0] + p[1];

/** A name plate for every place: over its cartons, or at the back corner of an empty one. Plates that would cover each other move apart. */
function spread(g: Geo, spots: Spot[], unit: number, boxes: boolean): { s: Spot; x: number; y: number }[] {
  const tiny = g.k < 15;
  const out = spots.map((s) => {
    const floor = s.floor as Point[];
    const full = boxes && s.cartons > 0;
    const high = full ? Math.min(LEVELS, Math.ceil(Math.ceil(s.cartons / unit) / pitches(floor, g.box).length)) * tallOf(g.box) : 0;
    const back = floor.reduce((a, b) => (sum(b) < sum(a) ? b : a));
    const [cx, cy] = full ? middle(floor) : back;
    const [x, y] = g.at(cx, cy, high + (full ? 0.35 : 0.1));
    const w = s.name.length * (tiny ? 5.4 : 7) + (full ? String(s.cartons).length * (tiny ? 7 : 9) + 8 : 0) + (tiny ? 12 : 20);
    return { s, x, y, w, h: tiny ? 20 : 29 };
  });
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const [a, b] = [out[i], out[j]];
        const dx = (a.w + b.w) / 2 + 3 - Math.abs(a.x - b.x);
        const dy = (a.h + b.h) / 2 + 2 - Math.abs(a.y - b.y);
        if (dx <= 0 || dy <= 0) continue;
        moved = true;
        if (dy <= dx) {
          const up = a.y <= b.y ? 1 : -1;
          a.y -= (up * dy) / 2;
          b.y += (up * dy) / 2;
        } else {
          const left = a.x <= b.x ? 1 : -1;
          a.x -= (left * dx) / 2;
          b.x += (left * dx) / 2;
        }
      }
    if (!moved) break;
  }
  return out.map(({ s, x, y, w }) => ({ s, x: Math.min(g.w - w / 2, Math.max(w / 2, x)), y }));
}
const hold = (x: number, y: number, [x0, y0, x1, y1]: Geo["edge"]): Point => [Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y))];

/** The same person stands at the same spot each time a day is replayed. */
function scatter(seed: string, i: number, floor: Point[], swing: number): Point {
  let h = 2166136261 ^ i;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const u = ((h >>> 0) % 1000) / 1000;
  const v = (((h >>> 10) >>> 0) % 1000) / 1000;
  const xs = floor.map((p) => p[0]);
  const ys = floor.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [x0 + (x1 - x0) * (0.15 + 0.7 * u) + 0.4 * Math.sin(swing + u * 6), y1 - 0.25 - (y1 - y0) * 0.2 * v + 0.25 * Math.cos(swing * 0.7 + v * 6)];
}

export interface Day {
  from: string;
  to: string;
  moves: { id: string; at: string; end: string; direction: "in" | "out" | "inside"; from_zone: string | null; to_zone: string | null; cartons: number; verdict: string }[];
  people: { zone: string; at: string; end: string; people: number }[];
  records: { id: number; at: string; text: string }[];
  blind: { camera: string; at: string; end: string; status: string }[];
}

/** What the hall looked like at one moment of a past day. */
export function hallAt(day: Day, spots: Spot[], now: number, look = 6 * 60_000): { walkers: Walker[]; trips: Trip[]; blind: Set<string> } {
  const floors = new Map(spots.filter((s) => s.floor).map((s) => [s.id, s.floor as Point[]]));
  const gate = spots.find((s) => s.kind === "gate" && s.floor);
  const at = (x: string) => Date.parse(x);
  const walkers: Walker[] = [];
  for (const [i, p] of day.people.entries()) {
    const floor = floors.get(p.zone);
    if (!floor || at(p.at) > now || at(p.end) < now) continue;
    for (let n = 0; n < Math.min(6, p.people); n++) {
      const [x, y] = scatter(p.zone + i, n, floor, now / 240_000);
      walkers.push({ key: `${i}-${n}`, x, y, carry: false });
    }
  }
  const trips: Trip[] = [];
  for (const m of day.moves) {
    const s = at(m.at);
    if (s > now || s < now - look || m.verdict === "no" || m.verdict === "auto_no") continue;
    const from = floors.get(m.from_zone ?? "") ?? (m.direction === "in" ? gate?.floor : null);
    const to = floors.get(m.to_zone ?? "") ?? (m.direction === "out" ? gate?.floor : null);
    if (from && to) trips.push({ key: m.id, from: middle(from), to: middle(to), way: m.direction });
  }
  return { walkers, trips, blind: new Set(day.blind.filter((b) => at(b.at) <= now && at(b.end) >= now).map((b) => b.camera)) };
}

/** Runs a clock over a past day, and hurries through the time in which nothing happened. */
export function useReplay(day: Day | undefined, speed = 420) {
  const marks = useMemo(() => (day ? [...day.moves.map((m) => Date.parse(m.at)), ...day.records.map((r) => Date.parse(r.at)), ...day.people.map((p) => Date.parse(p.at))].sort((a, b) => a - b) : []), [day]);
  const first = marks.length ? marks[0] - 5 * 60_000 : day ? Date.parse(day.from) : 0;
  const last = marks.length ? marks[marks.length - 1] + 10 * 60_000 : day ? Date.parse(day.to) : 1;
  const [now, setNow] = useState(0);
  const [running, setRunning] = useState(false);
  const clock = useRef(0);
  clock.current = now || first;
  useEffect(() => setNow(0), [day?.from]);
  useEffect(() => {
    if (!running) return;
    let old = performance.now();
    let frame = 0;
    const step = (time: number) => {
      const dt = Math.min(100, time - old);
      if (dt >= 33) {
        old = time;
        const here = clock.current;
        const next = marks.find((m) => m > here - 4 * 60_000);
        const quiet = next === undefined || next > here + 12 * 60_000;
        const then = Math.min(last, here + dt * speed * (quiet ? 9 : 1));
        clock.current = then;
        setNow(then);
        if (then >= last) return setRunning(false);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [running, marks, last, speed]);
  return {
    now: now || first,
    first,
    last,
    running,
    seek: (to: number) => setNow(to),
    play: () => {
      if (clock.current >= last - 1000) setNow(first);
      setRunning(true);
    },
    pause: () => setRunning(false),
  };
}
