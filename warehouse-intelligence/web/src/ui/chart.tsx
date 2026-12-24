/** Charts: thin marks, one axis, words in ink, the numbers also in a table. */
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { num, t } from "../lib/say.ts";
import { B } from "./bits.tsx";

export interface Series {
  key: string;
  name: string;
  colour: string;
}
export interface Row {
  key: string;
  /** Said in the tooltip and the table. */
  label: string;
  /** Under the axis, where there is room. */
  tick?: string;
  values: Record<string, number>;
}

function useSize() {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const seen = new ResizeObserver(() => setW(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [box, w] as const;
}

const STEPS = [1, 2, 2.5, 5, 10];
function scale(most: number): number[] {
  if (most <= 0) return [0, 1];
  const raw = most / 3;
  const ten = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, (STEPS.find((s) => s * ten >= raw) ?? 10) * ten);
  const out = [0];
  while (out[out.length - 1] < most) out.push(out[out.length - 1] + step);
  return out;
}
/** A bar with a square foot and a rounded end. */
const bar = (x: number, y: number, w: number, h: number, round: boolean) => {
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

export function Legend({ of }: { of: Series[] }) {
  return (
    <div className="legend">
      {of.map((s) => (
        <span key={s.key}>
          <i style={{ background: s.colour }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

function Table({ rows, series, head, say }: { rows: Row[]; series: Series[]; head: string; say: (n: number) => string }) {
  return (
    <div className="scroll chart-table">
      <table>
        <thead>
          <tr>
            <th>{head}</th>
            {series.map((s) => (
              <th key={s.key} className="r">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.label}</td>
              {series.map((s) => (
                <td key={s.key} className="r">
                  {say(r.values[s.key] ?? 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Bars standing on each other (`stack`) or side by side; or one line with a pale area under it. */
export function Chart({
  rows,
  series,
  name,
  head,
  high = 170,
  form = "stack",
  unit,
  say = num,
  mark,
  tools,
}: {
  rows: Row[];
  series: Series[];
  name: string;
  head: string;
  high?: number;
  form?: "stack" | "side" | "line";
  unit?: string;
  say?: (n: number) => string;
  /** A line to compare with, for example the low-stock limit. */
  mark?: { at: number; name: string };
  tools?: ReactNode;
}) {
  const [box, width] = useSize();
  const [on, setOn] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const id = useId();
  const tops = rows.map((r) => (form === "stack" ? series.reduce((a, s) => a + (r.values[s.key] ?? 0), 0) : Math.max(0, ...series.map((s) => r.values[s.key] ?? 0))));
  const ticks = scale(Math.max(...tops, mark?.at ?? 0, 0));
  const most = ticks[ticks.length - 1];
  const left = 8 + Math.max(...ticks.map((n) => short(n).length)) * 7.2;
  const right = 6;
  const plot = Math.max(10, width - left - right);
  const pitch = plot / Math.max(1, rows.length);
  const y = (v: number) => 8 + (high - 8) * (1 - v / most);
  const x = (i: number) => left + pitch * (i + 0.5);
  const every = Math.max(1, Math.ceil(rows.filter((r) => r.tick).length / Math.max(1, Math.floor(plot / 62))));
  let shown = -1;
  const near = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return null;
    const i = Math.floor((clientX - r.left - left) / pitch);
    return i >= 0 && i < rows.length ? i : null;
  };
  const row = on === null ? null : rows[on];

  return (
    <div className="stack tight">
      <div className="row wrap">
        {series.length > 1 && <Legend of={series} />}
        {unit && <span className="small soft">{unit}</span>}
        <span className="end row">
          {tools}
          <B small look="quiet" run={() => setTable(!table)} aria-expanded={table} aria-controls={id}>
            {table ? t("Picture", "تصویر") : t("Numbers", "اعداد")}
          </B>
        </span>
      </div>
      <div id={id}>
        {table ? (
          <Table rows={rows} series={series} head={head} say={say} />
        ) : (
          <div
            className="chart"
            ref={box}
            dir="ltr"
            role="group"
            aria-label={name}
            onPointerMove={(e) => setOn(near(e.clientX))}
            onPointerDown={(e) => setOn(near(e.clientX))}
            onPointerLeave={() => setOn(null)}
          >
            {width > 0 && (
              <svg height={high + 26} viewBox={`0 0 ${width} ${high + 26}`}>
                {ticks.map((v) => (
                  <g key={v}>
                    <line className="grid" x1={left} x2={width - right} y1={y(v)} y2={y(v)} />
                    <text className="axis" x={left - 7} y={y(v) + 4} textAnchor="end">
                      {short(v)}
                    </text>
                  </g>
                ))}
                {on !== null && form !== "line" && <rect className="hover" x={left + pitch * on} y={4} width={pitch} height={high - 4} />}
                {form === "line" ? <Line rows={rows} s={series[0]} x={x} y={y} on={on} high={high} /> : rows.map((r, i) => <Bars key={r.key} r={r} series={series} form={form} x={x(i)} pitch={pitch} y={y} />)}
                {mark && mark.at > 0 && (
                  <g>
                    <line x1={left} x2={width - right} y1={y(mark.at)} y2={y(mark.at)} className="limit" />
                    <text className="axis strong" x={width - right} y={y(mark.at) - 6} textAnchor="end">
                      {mark.name}
                    </text>
                  </g>
                )}
                {rows.map((r, i) => {
                  if (!r.tick) return null;
                  shown++;
                  if (shown % every) return null;
                  return (
                    <text key={r.key} className="axis" x={x(i)} y={high + 19} textAnchor="middle">
                      {r.tick}
                    </text>
                  );
                })}
                {rows.map((r, i) => (
                  <rect key={r.key} className="hit" x={left + pitch * i} y={0} width={pitch} height={high} tabIndex={0} aria-label={`${r.label}: ${series.map((s) => `${s.name} ${say(r.values[s.key] ?? 0)}`).join(", ")}`} onFocus={() => setOn(i)} onBlur={() => setOn(null)} />
                ))}
              </svg>
            )}
            {row && on !== null && (
              <div className="tip" style={{ left: Math.min(Math.max(0, x(on) - 80), Math.max(0, width - 172)), bottom: high + 34 - Math.min(high - 30, Math.max(20, high - y(tops[on]))) }}>
                <div className="soft">{row.label}</div>
                {series.map((s) => (
                  <div key={s.key}>
                    <i style={{ background: s.colour }} />
                    <b>{say(row.values[s.key] ?? 0)}</b> {s.name}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function short(n: number): string {
  if (n >= 10_000_000) return `${num(n / 10_000_000)}cr`;
  if (n >= 100_000) return `${num(n / 100_000)}lac`;
  if (n >= 10_000) return `${num(n / 1000)}k`;
  return num(n);
}

function Bars({ r, series, form, x, pitch, y }: { r: Row; series: Series[]; form: "stack" | "side"; x: number; pitch: number; y: (v: number) => number }) {
  const some = series.filter((s) => (r.values[s.key] ?? 0) > 0);
  if (form === "stack") {
    const w = Math.max(2, Math.min(24, pitch - Math.max(2, pitch * 0.28)));
    let foot = 0;
    return some.map((s, i) => {
      const v = r.values[s.key];
      const [top, low] = [y(foot + v), y(foot)];
      foot += v;
      const gap = i > 0 ? 2 : 0;
      return <path key={s.key} d={bar(x - w / 2, top, w, Math.max(1, low - top - gap), i === some.length - 1)} style={{ fill: s.colour }} />;
    });
  }
  const w = Math.max(2, Math.min(24, (pitch * 0.72 - 2 * (series.length - 1)) / series.length));
  const all = w * series.length + 2 * (series.length - 1);
  return series.map((s, i) => {
    const v = r.values[s.key] ?? 0;
    return v > 0 && <path key={s.key} d={bar(x - all / 2 + i * (w + 2), y(v), w, Math.max(1, y(0) - y(v)), true)} style={{ fill: s.colour }} />;
  });
}

function Line({ rows, s, x, y, on, high }: { rows: Row[]; s: Series; x: (i: number) => number; y: (v: number) => number; on: number | null; high: number }) {
  const pts = rows.map((r, i) => [x(i), y(r.values[s.key] ?? 0)]);
  if (!pts.length) return null;
  const path = `M${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("L")}`;
  const end = pts[on ?? pts.length - 1];
  return (
    <g>
      <path d={`${path}V${high}H${pts[0][0]}Z`} style={{ fill: s.colour, opacity: 0.1 }} />
      {on !== null && <line x1={end[0]} x2={end[0]} y1={4} y2={high} className="cross" />}
      <path d={path} style={{ stroke: s.colour, strokeWidth: 2, fill: "none", strokeLinejoin: "round", strokeLinecap: "round" }} />
      <circle cx={end[0]} cy={end[1]} r={5} style={{ fill: s.colour }} className="end-dot" />
    </g>
  );
}

/** Ranked bars lying down, each with its name and its number. */
export function Ranks({ rows, say = num, colour = "var(--in)" }: { rows: { key: string; name: ReactNode; value: number; under?: ReactNode }[]; say?: (n: number) => string; colour?: string }) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="ranks">
      {rows.map((r) => (
        <li key={r.key}>
          <span className="grow">{r.name}</span>
          <b className="n">{say(r.value)}</b>
          <span className="lane">
            <i style={{ width: `${(100 * r.value) / most}%`, background: colour }} />
          </span>
          {r.under && <span className="under small soft">{r.under}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Meter({ value, of, name }: { value: number; of: number; name: string }) {
  return (
    <div className="meter" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={of} aria-valuenow={value}>
      <i style={{ width: `${Math.min(100, (100 * value) / Math.max(1, of))}%` }} />
    </div>
  );
}
