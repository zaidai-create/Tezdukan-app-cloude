/** The live picture of a camera with what the system sees in it. Pictures and findings come separately and carry
 *  their time; the screen shows both a moment later, so that a box always sits on its person. */
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export type Box4 = [number, number, number, number];
export interface Seen {
  at: number;
  people: { id: number; box: Box4; carry: number | null }[];
  cartons: [number, number, number, number, number][];
  passed?: { id: number; way: "in" | "out"; at: number; carry: number | null }[];
}
export interface DoorLine {
  a: [number, number];
  b: [number, number];
  inside: [number, number];
}
export interface EyeCamera {
  id: string;
  name: string;
  is_gate: boolean;
  status: string;
  enabled?: boolean;
  gate_line?: DoorLine | null;
}

interface Look {
  frames: { at: number; picture: ImageBitmap }[];
  scenes: Seen[];
  /** Server time minus the clock of this page. */
  skew: number;
  /** How much later than its picture a finding arrives. */
  lag: number;
  gone: boolean;
  size: [number, number];
}
const fresh = (): Look => ({ frames: [], scenes: [], skew: Number.NaN, lag: 0.35, gone: false, size: [16, 9] });

/** One connection for all cameras of a screen. */
function useLooks(ids: string[], rate: number) {
  const looks = useRef(new Map<string, Look>());
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    const all = looks.current;
    for (const id of key.split(",")) all.set(id, fresh());
    const stop = new AbortController();
    void (async () => {
      while (!stop.signal.aborted) {
        try {
          const answer = await fetch(`/api/live/pictures?cameras=${key}&rate=${rate}&smooth=true`, { signal: stop.signal, credentials: "same-origin" });
          if (!answer.ok || !answer.body) throw new Error(String(answer.status));
          await read(answer.body.getReader(), all);
        } catch {
          /* the line was cut: try again below */
        }
        if (!stop.signal.aborted) await new Promise((r) => setTimeout(r, 1500));
      }
    })();
    return () => {
      stop.abort();
      for (const look of all.values()) for (const f of look.frames) f.picture.close();
      all.clear();
    };
  }, [key, rate]);
  return looks;
}

async function read(reader: ReadableStreamDefaultReader<Uint8Array>, all: Map<string, Look>) {
  let kept = new Uint8Array(0);
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const joined = new Uint8Array(kept.length + value.length);
    joined.set(kept);
    joined.set(value, kept.length);
    kept = joined;
    for (;;) {
      if (kept.length < 4) break;
      const n = new DataView(kept.buffer, kept.byteOffset).getUint32(0);
      if (kept.length < 4 + n) break;
      take(kept.subarray(4, 4 + n), all);
      kept = kept.slice(4 + n);
    }
  }
}

function take(part: Uint8Array, all: Map<string, Look>) {
  const hex = [...part.subarray(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const look = all.get(`${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`);
  if (!look) return;
  const rest = part.subarray(16);
  if (!rest.length) return void (look.gone = true);
  look.gone = false;
  const n = new DataView(rest.buffer, rest.byteOffset).getUint32(0);
  const head = JSON.parse(new TextDecoder().decode(rest.subarray(4, 4 + n)));
  const picture = rest.slice(4 + n);
  const now = performance.now() / 1000;
  if (picture.length) {
    // The smallest delay ever seen says best how the two clocks differ.
    const skew = head.at - now;
    look.skew = Number.isNaN(look.skew) || skew > look.skew ? skew : look.skew + (skew - look.skew) * 0.01;
    void createImageBitmap(new Blob([picture], { type: "image/jpeg" }))
      .then((bitmap) => {
        look.size = [bitmap.width, bitmap.height];
        look.frames.push({ at: head.at, picture: bitmap });
        while (look.frames.length > 40) look.frames.shift()?.picture.close();
      })
      .catch(() => {});
  }
  if (!head.raw) {
    look.scenes.push(head as Seen);
    if (look.scenes.length > 40) look.scenes.shift();
    const lag = now + look.skew - head.at;
    if (lag > 0 && lag < 3) look.lag += (Math.max(lag, look.lag * 0.98) - look.lag) * 0.3;
  }
}

const between = (a: number, b: number, f: number) => a + (b - a) * f;
/** Where everybody stood at that moment, worked out between two findings. */
function sceneAt(scenes: Seen[], at: number): Seen | null {
  let i = scenes.length - 1;
  while (i >= 0 && scenes[i].at > at) i--;
  const a = scenes[i];
  const b = scenes[i + 1];
  if (!a) return b && b.at - at < 0.4 ? b : null;
  if (!b || b.at - a.at > 1.2) return at - a.at < 0.9 ? a : null;
  const f = (at - a.at) / (b.at - a.at);
  return {
    ...a,
    cartons: f < 0.5 ? a.cartons : b.cartons,
    people: a.people.flatMap((p) => {
      const q = b.people.find((x) => x.id === p.id);
      if (!q) return f < 0.6 ? [p] : [];
      return [{ ...p, carry: q.carry ?? p.carry, box: p.box.map((v, k) => between(v, q.box[k], f)) as Box4 }];
    }),
  };
}

const CARRYING = 0.5;
const SAFFRON = "#ffb020";
const MINT = "#37cf94";

function draw(ctx: CanvasRenderingContext2D, w: number, h: number, scene: Seen | null, line: DoorLine | null | undefined, unit: number) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (line) door(ctx, w, h, line, unit);
  if (!scene) return;
  ctx.lineWidth = 1.4 * unit;
  ctx.strokeStyle = "rgb(55 207 148 / 0.85)";
  ctx.fillStyle = "rgb(55 207 148 / 0.1)";
  for (const [score, x0, y0, x1, y1] of scene.cartons) {
    if (score < 0.35) continue;
    ctx.beginPath();
    ctx.roundRect(x0 * w, y0 * h, (x1 - x0) * w, (y1 - y0) * h, 4 * unit);
    ctx.fill();
    ctx.stroke();
  }
  for (const p of scene.people) {
    const carries = (p.carry ?? 0) >= CARRYING;
    const [x, y, bw, bh] = [p.box[0] * w, p.box[1] * h, (p.box[2] - p.box[0]) * w, (p.box[3] - p.box[1]) * h];
    corners(ctx, x, y, bw, bh, carries ? SAFFRON : "#ffffff", (carries ? 3.4 : 2) * unit, unit);
    if (carries) label(ctx, x + bw / 2, y - 9 * unit, "Carrying", unit);
  }
}

function corners(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, colour: string, thick: number, unit: number) {
  const r = Math.min(10 * unit, w / 4, h / 4);
  const l = Math.min(26 * unit, w / 3, h / 3);
  ctx.strokeStyle = "rgb(0 0 0 / 0.35)";
  for (const width of [thick + 2.4 * unit, thick]) {
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const [cx, cy, dx, dy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x + w, y + h, -1, -1],
      [x, y + h, 1, -1],
    ]) {
      ctx.moveTo(cx, cy + dy * l);
      ctx.lineTo(cx, cy + dy * r);
      ctx.quadraticCurveTo(cx, cy, cx + dx * r, cy);
      ctx.lineTo(cx + dx * l, cy);
    }
    ctx.stroke();
    ctx.strokeStyle = colour;
  }
}

function label(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, unit: number) {
  ctx.font = `700 ${13.5 * unit}px "Inter Variable", sans-serif`;
  const w = ctx.measureText(text).width + 20 * unit;
  const h = 25 * unit;
  const top = Math.max(4 * unit, y - h);
  ctx.fillStyle = SAFFRON;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, top, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = "#241700";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, top + h / 2 + 0.5 * unit);
}

function door(ctx: CanvasRenderingContext2D, w: number, h: number, line: DoorLine, unit: number) {
  const [ax, ay, bx, by] = [line.a[0] * w, line.a[1] * h, line.b[0] * w, line.b[1] * h];
  ctx.save();
  ctx.setLineDash([9 * unit, 9 * unit]);
  ctx.lineWidth = 2.4 * unit;
  ctx.strokeStyle = MINT;
  ctx.shadowColor = "rgb(0 0 0 / 0.5)";
  ctx.shadowBlur = 5 * unit;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.restore();
  // Which side is the godown? The two words stand on their sides, at the end of the line nearer to the edge of the picture: people pass in the middle.
  const long = Math.hypot(bx - ax, by - ay) || 1;
  let [nx, ny] = [-(by - ay) / long, (bx - ax) / long];
  if (nx * (line.inside[0] * w - ax) + ny * (line.inside[1] * h - ay) < 0) [nx, ny] = [-nx, -ny];
  const edge = (x: number, y: number) => Math.min(x / w, 1 - x / w, y / h, 1 - y / h);
  const at = edge(ax, ay) < edge(bx, by) ? 0.12 : 0.88;
  const [mx, my] = [ax + (bx - ax) * at, ay + (by - ay) * at];
  ctx.font = `650 ${12 * unit}px "Inter Variable", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [text, side] of [
    ["Godown", 1],
    ["Outside", -1],
  ] as const) {
    const tw = ctx.measureText(text).width + 16 * unit;
    const off = Math.abs(nx) * (tw / 2 + 9 * unit) + Math.abs(ny) * 21 * unit;
    const [x, y] = [mx + nx * side * off, my + ny * side * off];
    ctx.fillStyle = "rgb(7 26 17 / 0.62)";
    ctx.beginPath();
    ctx.roundRect(x - tw / 2, y - 11 * unit, tw, 22 * unit, 11 * unit);
    ctx.fill();
    ctx.fillStyle = "#d9f7e8";
    ctx.fillText(text, x, y + 0.5 * unit);
  }
}

export interface Glance {
  people: number;
  cartons: number;
  live: boolean;
}

export function LiveEye({ of: camera, looks, onPass, onGlance, children }: { of: EyeCamera; looks: React.RefObject<Map<string, Look>>; onPass?: (way: "in" | "out") => void; onGlance?: (g: Glance) => void; children?: ReactNode }) {
  const paper = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"wait" | "live" | "gone">("wait");
  const [flash, setFlash] = useState<{ way: "in" | "out"; key: number } | null>(null);
  const pass = useRef(onPass);
  const tell = useRef(onGlance);
  pass.current = onPass;
  tell.current = onGlance;
  const line = useRef(camera.gate_line);
  line.current = camera.is_gate ? camera.gate_line : null;
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    let told = "";
    let was = "wait";
    let since = performance.now();
    const done = new Set<string>();
    const go = () => {
      frame = requestAnimationFrame(go);
      const look = looks.current?.get(camera.id);
      const c = paper.current;
      if (!look || !c) return;
      const now = performance.now() / 1000;
      const at = now + look.skew - Math.min(1.3, look.lag + 0.18);
      let i = look.frames.length - 1;
      while (i > 0 && look.frames[i].at > at) i--;
      const f = look.frames[i];
      const next = f && now + look.skew - f.at < 6 ? "live" : look.gone || performance.now() - since > 9000 ? "gone" : was === "live" && f ? "gone" : "wait";
      if (next !== was) {
        was = next;
        since = performance.now();
        setState(next as "wait");
      }
      if (!f || next !== "live") return;
      const scene = sceneAt(look.scenes, f.at);
      const note = JSON.stringify([scene?.people.length ?? 0, scene?.cartons.filter((x) => x[0] >= 0.35).length ?? 0]);
      if (note !== told) {
        told = note;
        const [people, cartons] = JSON.parse(note);
        tell.current?.({ people, cartons, live: true });
      }
      for (const s of look.scenes)
        for (const p of s.passed ?? []) {
          const name = `${p.id}.${p.at}`;
          if (done.has(name) || p.at > f.at) continue;
          done.add(name);
          if ((p.carry ?? 0) < CARRYING || f.at - p.at > 3) continue;
          setFlash({ way: p.way, key: p.at });
          pass.current?.(p.way);
        }
      if (shown === f.at && !scene) return;
      shown = f.at;
      const wide = Math.min(1920, Math.round(c.clientWidth * Math.min(2, devicePixelRatio)));
      const [pw, ph] = [f.picture.width, f.picture.height];
      const high = Math.round((wide * c.clientHeight) / Math.max(1, c.clientWidth));
      if (c.width !== wide || c.height !== high) [c.width, c.height] = [wide, high];
      const ctx = c.getContext("2d", { alpha: false });
      if (!ctx) return;
      const by = Math.min(wide / pw, high / ph);
      const [w, h] = [pw * by, ph * by];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#0b120f";
      ctx.fillRect(0, 0, wide, high);
      ctx.translate((wide - w) / 2, (high - h) / 2);
      ctx.drawImage(f.picture, 0, 0, w, h);
      draw(ctx, w, h, scene, line.current, wide / Math.max(420, Math.min(1000, c.clientWidth)));
    };
    frame = requestAnimationFrame(go);
    return () => cancelAnimationFrame(frame);
  }, [camera.id, looks]);
  return (
    <div className="live">
      <canvas ref={paper} role="img" aria-label={`Live picture of ${camera.name}`} />
      {state !== "live" && (
        <div className="live-none">
          <b>{state === "wait" ? "Waiting for the picture" : "No picture right now"}</b>
          <span>{state === "wait" ? camera.name : `${camera.name} is not sending. The rest of the system keeps working.`}</span>
        </div>
      )}
      {flash && (
        <div key={flash.key} className="passing" style={{ "--flash": flash.way === "in" ? "#257de0" : "#e0601f" } as React.CSSProperties} role="status">
          <b className="row">
            {flash.way === "in" ? <ArrowDownLeft aria-hidden /> : <ArrowUpRight aria-hidden />}
            {flash.way === "in" ? "Goods coming in" : "Goods going out"}
          </b>
        </div>
      )}
      {children}
    </div>
  );
}

export { useLooks };
