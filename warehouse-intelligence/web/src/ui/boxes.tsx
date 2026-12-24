/** A part of a camera picture with the cartons the detector marked. A person can take marks away and draw new ones. */
import { Undo2 } from "lucide-react";
import { type PointerEvent, useRef, useState } from "react";
import { num, t } from "../lib/say.ts";
import { B } from "./bits.tsx";

export type Mark = [kind: string, score: number, x0: number, y0: number, x1: number, y1: number];
export interface Frame {
  id: string;
  camera_id: string;
  camera: string | null;
  at: string;
  width: number;
  height: number;
  boxes: Mark[];
  region: [number, number, number, number] | null;
}

const within = (b: Mark, [x0, y0, x1, y1]: [number, number, number, number]) => {
  const [cx, cy] = [(b[2] + b[4]) / 2, (b[3] + b[5]) / 2];
  return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
};
export const shownMarks = (f: Frame) => f.boxes.filter((b) => within(b, f.region ?? [0, 0, 1, 1]));

export function MarkedPicture({ frame, marks, onChange }: { frame: Frame; marks: Mark[]; onChange?: (m: Mark[]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<[number, number, number, number] | null>(null);
  const [x0, y0, x1, y1] = frame.region ?? [0, 0, 1, 1];
  const [w, h] = [frame.width, frame.height];
  const line = ((x1 - x0) * w) / 330;
  const where = (e: PointerEvent): [number, number] => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current?.getScreenCTM()?.inverse());
    return [Math.min(x1, Math.max(x0, p.x / w)), Math.min(y1, Math.max(y0, p.y / h))];
  };
  const least = 0.012;
  return (
    <svg
      ref={svg}
      className={`marks${onChange ? " edit" : ""}`}
      viewBox={`${x0 * w} ${y0 * h} ${(x1 - x0) * w} ${(y1 - y0) * h}`}
      role="img"
      aria-label={t(`Picture with ${marks.length} marked cartons`, `تصویر، ${marks.length} کارٹن پر نشان`)}
      onPointerDown={(e) => {
        if (!onChange) return;
        svg.current?.setPointerCapture(e.pointerId);
        const p = where(e);
        setDraft([...p, ...p]);
      }}
      onPointerMove={(e) => draft && setDraft([draft[0], draft[1], ...where(e)])}
      onPointerUp={(e) => {
        if (!draft || !onChange) return;
        const p = where(e);
        const box: [number, number, number, number] = [Math.min(draft[0], p[0]), Math.min(draft[1], p[1]), Math.max(draft[0], p[0]), Math.max(draft[1], p[1])];
        setDraft(null);
        if (box[2] - box[0] > least && box[3] - box[1] > least) return onChange([...marks, ["carton", 1, ...box]]);
        // A tap takes the smallest mark under the finger away.
        const hit = marks.filter((b) => p[0] >= b[2] && p[0] <= b[4] && p[1] >= b[3] && p[1] <= b[5]).sort((a, b) => (a[4] - a[2]) * (a[5] - a[3]) - (b[4] - b[2]) * (b[5] - b[3]))[0];
        if (hit) onChange(marks.filter((b) => b !== hit));
      }}
      onPointerCancel={() => setDraft(null)}
    >
      <image href={`/api/frame/${frame.id}`} width={w} height={h} />
      {marks.map((b, i) => (
        <rect key={i} className={b[0]} x={b[2] * w} y={b[3] * h} width={(b[4] - b[2]) * w} height={(b[5] - b[3]) * h} strokeWidth={line * (b[0] === "carton" ? 1.6 : 0.8)} rx={line} />
      ))}
      {draft && <rect className="draft" x={Math.min(draft[0], draft[2]) * w} y={Math.min(draft[1], draft[3]) * h} width={Math.abs(draft[2] - draft[0]) * w} height={Math.abs(draft[3] - draft[1]) * h} strokeWidth={line * 1.6} />}
    </svg>
  );
}

export function MarkEditor({ frame, onSave, onCancel }: { frame: Frame; onSave: (m: Mark[]) => Promise<unknown>; onCancel: () => void }) {
  const [steps, setSteps] = useState<Mark[][]>([shownMarks(frame)]);
  const marks = steps[steps.length - 1];
  const cartons = marks.filter((b) => b[0] === "carton").length;
  return (
    <div className="stack">
      <p>
        <b>{t("Tap a wrong mark to remove it. Draw a box around a carton that was missed.", "غلط نشان کو چھو کر ہٹائیں۔ جو کارٹن رہ گیا اس کے گرد خانہ بنائیں۔")}</b>
      </p>
      <MarkedPicture frame={frame} marks={marks} onChange={(m) => setSteps([...steps, m])} />
      <div className="row wrap">
        <B look="go" run={() => onSave(marks)}>
          {t(`These ${num(cartons)} are right`, `یہ ${num(cartons)} درست ہیں`)}
        </B>
        <B icon={Undo2} disabled={steps.length < 2} run={() => setSteps(steps.slice(0, -1))}>
          {t("One step back", "ایک قدم واپس")}
        </B>
        <B look="quiet" run={onCancel}>
          {t("Leave it", "رہنے دیں")}
        </B>
      </div>
    </div>
  );
}
