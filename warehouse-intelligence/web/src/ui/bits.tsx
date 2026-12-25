/** The small parts every screen is made of. */
import { ArrowLeft, Check, CircleAlert, LoaderCircle, Minus, Plus, RefreshCw, X } from "lucide-react";
import { type ButtonHTMLAttributes, type ComponentType, type InputHTMLAttributes, type ReactNode, type SVGProps, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Refused } from "../lib/api.ts";
import { useData } from "../lib/data.ts";
import { A, back } from "../lib/route.tsx";

export type Icon = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;

// --- short messages at the bottom of the screen ------------------------------------------------------------

interface Toast {
  id: number;
  text: string;
  bad?: boolean;
  undo?: { label: string; run: () => Promise<unknown> | void };
}
let toasts: Toast[] = [];
let next = 1;
const seers = new Set<() => void>();
const show = (list: Toast[]) => {
  toasts = list;
  for (const f of seers) f();
};
export function say(text: string, more: Omit<Toast, "id" | "text"> = {}) {
  const id = next++;
  show([...toasts.slice(-2), { id, text, ...more }]);
  window.setTimeout(() => show(toasts.filter((x) => x.id !== id)), more.bad ? 8000 : more.undo ? 7000 : 3500);
}
export const complain = (e: unknown) => say(e instanceof Error ? e.message : String(e), { bad: true });

export function Toasts() {
  const list = useSyncExternalStore(
    (f) => (seers.add(f), () => void seers.delete(f)),
    () => toasts,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((x) => (
        <div key={x.id} className={`toast${x.bad ? " bad" : ""}`}>
          <span className="grow">{x.text}</span>
          {x.undo && (
            <button
              type="button"
              onClick={() => {
                show(toasts.filter((y) => y.id !== x.id));
                void Promise.resolve(x.undo?.run()).catch(complain);
              }}
            >
              {x.undo.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// --- buttons ---------------------------------------------------------------------------------------------------

type Look = "go" | "quiet" | "stop";
interface Press extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  look?: Look;
  small?: boolean;
  wide?: boolean;
  icon?: Icon;
  run?: () => unknown;
  /** Shown after it worked. */
  done?: string;
}

/** A button. If it starts work on the warehouse computer it cannot be pressed twice, and it says when that failed. */
export function B({ look, small, wide, icon: I, run, done, children, className, disabled, ...rest }: Press) {
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const press = () => {
    if (busy || !run) return;
    let answer: unknown;
    try {
      answer = run();
    } catch (e) {
      return complain(e);
    }
    if (!(answer instanceof Promise)) return;
    setBusy(true);
    answer
      .then(() => done && say(done))
      .catch(complain)
      .finally(() => alive.current && setBusy(false));
  };
  const cls = ["b", look, small && "small", wide && "wide", I && !children && "icon", className].filter(Boolean).join(" ");
  return (
    <button type="button" className={cls} disabled={disabled} aria-busy={busy || undefined} onClick={press} {...rest}>
      {busy ? <LoaderCircle size={small ? 17 : 20} className="spin" aria-hidden /> : I && <I size={small ? 17 : 20} aria-hidden />}
      {children}
    </button>
  );
}

/** A link that looks like a button. */
export function BA({ to, look, small, wide, icon: I, children }: { to: string; look?: Look; small?: boolean; wide?: boolean; icon?: Icon; children: ReactNode }) {
  return (
    <A to={to} className={["b", look, small && "small", wide && "wide"].filter(Boolean).join(" ")}>
      {I && <I size={small ? 17 : 20} aria-hidden />}
      {children}
    </A>
  );
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  count?: number;
}
export function Chips<T extends string>({ of, value, onPick, name }: { of: Choice<T>[]; value: T; onPick: (v: T) => void; name: string }) {
  return (
    <div className="chips" role="group" aria-label={name}>
      {of.map((c) => (
        <button key={c.value} type="button" className="chip" aria-pressed={c.value === value} onClick={() => onPick(c.value)}>
          {c.label}
          {!!c.count && <span className="count">{c.count}</span>}
        </button>
      ))}
    </div>
  );
}

export type Tone = "good" | "warn" | "bad" | "plain";
export function Status({ tone = "plain", icon: I, children }: { tone?: Tone; icon?: Icon; children: ReactNode }) {
  return (
    <span className={`status ${tone}`}>
      {I && <I size={15} aria-hidden />}
      {children}
    </span>
  );
}

// --- entering things --------------------------------------------------------------------------------------------

export function Field({ name, hint, wrong, children }: { name: ReactNode; hint?: ReactNode; wrong?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="name">{name}</span>
      {children}
      {wrong ? <span className="hint wrong">{wrong}</span> : hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** Digits typed on an Urdu or Arabic keyboard are digits too. */
export const digits = (s: string) => s.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660));

type InProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: string; onText: (s: string) => void };
export function In({ onText, className = "", ...rest }: InProps) {
  return <input className={`in ${className}`} onChange={(e) => onText(e.target.value)} autoComplete="off" {...rest} />;
}
export function NumIn({ value, onNum, least = 0, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: number | null; onNum: (n: number | null) => void; least?: number }) {
  return (
    <input
      className="in n"
      inputMode="numeric"
      dir="ltr"
      autoComplete="off"
      value={value ?? ""}
      onChange={(e) => {
        const s = digits(e.target.value).replace(/[^\d-]/g, "");
        onNum(s === "" || s === "-" ? null : Math.max(least, Number.parseInt(s, 10)));
      }}
      onFocus={(e) => e.target.select()}
      {...rest}
    />
  );
}

/** Rupees as they are typed, kept as whole paisa. No fractions of a rupee are ever calculated with. */
export function toPaisa(text: string): number | null {
  const m = /^(\d{1,12})(?:\.(\d{0,2}))?$/.exec(digits(text).replace(/[,\s]/g, ""));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}
export const fromPaisa = (p: number | null | undefined) => (p == null ? "" : p % 100 ? `${Math.trunc(p / 100)}.${String(Math.abs(p % 100)).padStart(2, "0")}` : String(p / 100));
export function MoneyIn({ value, onPaisa, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: number | null; onPaisa: (n: number | null) => void }) {
  const [text, setText] = useState(fromPaisa(value));
  const last = useRef(value);
  if (last.current !== value) {
    last.current = value;
    if (toPaisa(text) !== value) setText(fromPaisa(value));
  }
  return (
    <input
      className="in n"
      inputMode="decimal"
      dir="ltr"
      autoComplete="off"
      value={text}
      aria-invalid={(text !== "" && toPaisa(text) === null) || undefined}
      onChange={(e) => {
        setText(e.target.value);
        const p = toPaisa(e.target.value);
        last.current = p;
        onPaisa(p);
      }}
      {...rest}
    />
  );
}

export function Pick({ value, onPick, of, empty, ...rest }: { value: string; onPick: (v: string) => void; of: { value: string; label: string }[]; empty?: string; disabled?: boolean; "aria-label"?: string }) {
  return (
    <select className="in" value={value} onChange={(e) => onPick(e.target.value)} {...rest}>
      {empty !== undefined && <option value="">{empty}</option>}
      {of.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Switch({ on, onSwitch, children, disabled }: { on: boolean; onSwitch: (on: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" disabled={disabled} onClick={() => onSwitch(!on)}>
      <span className="grow">{children}</span>
      <i aria-hidden />
    </button>
  );
}

/** Large plus and minus for thumbs in gloves. */
export function Stepper({ value, onNum, name, least = 0, most = 100_000 }: { value: number; onNum: (n: number) => void; name: string; least?: number; most?: number }) {
  const put = (n: number) => onNum(Math.min(most, Math.max(least, n)));
  return (
    <div className="stepper" dir="ltr">
      <button type="button" onClick={() => put(value - 1)} aria-label={`${name}: ${"one less"}`} disabled={value <= least}>
        <Minus aria-hidden />
      </button>
      <input
        inputMode="numeric"
        aria-label={name}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => put(Number.parseInt(digits(e.target.value).replace(/\D/g, "") || "0", 10))}
      />
      <button type="button" onClick={() => put(value + 1)} aria-label={`${name}: ${"one more"}`} disabled={value >= most}>
        <Plus aria-hidden />
      </button>
    </div>
  );
}

// --- what is there while there is nothing to see --------------------------------------------------------------------

export function Wait({ lines = 4 }: { lines?: number }) {
  return (
    <div className="wait" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <i key={i} style={{ width: `${[92, 70, 84, 58, 78, 64][i % 6]}%` }} />
      ))}
    </div>
  );
}
export function Trouble({ error, again }: { error: Refused; again?: () => void }) {
  return (
    <div className="empty">
      <CircleAlert aria-hidden />
      <b>{error.message}</b>
      {again && (
        <B icon={RefreshCw} small run={again}>
          Try again
        </B>
      )}
    </div>
  );
}
export function Empty({ title, children, icon: I = Check }: { title: string; children?: ReactNode; icon?: Icon }) {
  return (
    <div className="empty">
      <I aria-hidden />
      <b>{title}</b>
      {children}
    </div>
  );
}
export function Note({ tone = "plain", icon: I, children }: { tone?: Tone; icon?: Icon; children: ReactNode }) {
  return (
    <div className={`note ${tone}`}>
      {I && <I size={20} aria-hidden />}
      <div className="grow">{children}</div>
    </div>
  );
}

/** Shows what an address answers. `keep` leaves the last answer (paler) on the screen while a filter changes. */
export function Load<T = any>({ path, children, lines, keep }: { path: string | null; children: (data: T, reload: () => void) => ReactNode; lines?: number; keep?: boolean }) {
  const { data, error, reload } = useData<T>(path);
  const last = useRef<T | undefined>(undefined);
  if (data !== undefined) last.current = data;
  if (data !== undefined) return <>{children(data, reload)}</>;
  if (error) return <Trouble error={error} again={reload} />;
  if (keep && last.current !== undefined)
    return (
      <div className="pale" aria-busy="true">
        {children(last.current, reload)}
      </div>
    );
  return <Wait lines={lines} />;
}

// --- a sheet over the page --------------------------------------------------------------------------------------------

export function Sheet({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = old;
      d?.close();
    };
  }, []);
  return (
    <dialog
      ref={box}
      className={`sheet${wide ? " wide" : ""}`}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        if (e.target === box.current) onClose();
      }}
    >
      <div className="sheet-head">
        <h2 id={id} className="grow">
          {title}
        </h2>
        <B look="quiet" icon={X} aria-label="Close" run={onClose} />
      </div>
      <div className="sheet-body">{children}</div>
    </dialog>
  );
}

/** "Are you sure" for the few things that cannot be taken back, with room for a reason where the book needs one. */
export function Sure({ title, text, yes, look = "go", reason, onClose, run, done }: { title: string; text?: ReactNode; yes: string; look?: Look; reason?: string; onClose: () => void; run: (reason: string) => Promise<unknown>; done?: string }) {
  const [why, setWhy] = useState("");
  return (
    <Sheet title={title} onClose={onClose}>
      {text && <div>{text}</div>}
      {reason && (
        <Field name={reason}>
          <In value={why} onText={setWhy} autoFocus maxLength={300} />
        </Field>
      )}
      <div className="row wrap">
        <B look={look} done={done} disabled={!!reason && !why.trim()} run={() => run(why.trim()).then(onClose)}>
          {yes}
        </B>
        <B look="quiet" run={onClose}>
          Not now
        </B>
      </div>
    </Sheet>
  );
}

// --- page parts ---------------------------------------------------------------------------------------------------------

export function Head({ title, under, to, children }: { title: ReactNode; under?: ReactNode; to?: string; children?: ReactNode }) {
  return (
    <>
      {to && (
        <button type="button" className="back" onClick={() => back(to)}>
          <ArrowLeft size={18} className="flip" aria-hidden /> Back
        </button>
      )}
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          {under && <p>{under}</p>}
        </div>
        {children && <div className="row wrap">{children}</div>}
      </header>
    </>
  );
}

export function Card({ title, more, children, flush, pull, later }: { title?: ReactNode; more?: ReactNode; children: ReactNode; flush?: boolean; pull?: boolean; later?: boolean }) {
  return (
    <section className={`stack${later ? " later" : ""}`}>
      {(title || more) && (
        <div className="row">
          {title && <h2 className="grow">{title}</h2>}
          {more}
        </div>
      )}
      <div className={`card${flush ? " flush" : ""}${pull ? " pull" : ""}`}>{children}</div>
    </section>
  );
}

/** One field of a label: what it is, and its value, large. */
export function Cell({ name, children, under, to, long }: { name: ReactNode; children: ReactNode; under?: ReactNode; to?: string; long?: boolean }) {
  const inside = (
    <>
      <span className="name">{name}</span>
      <span>
        <span className="value big">{children}</span>
        {under && <span className="under"> {under}</span>}
      </span>
    </>
  );
  const cls = `cell${long ? " long" : ""}`;
  return to ? (
    <A to={to} className={cls}>
      {inside}
    </A>
  ) : (
    <div className={cls}>{inside}</div>
  );
}

/** One number that matters, with its sign. */
export function Tile({ name, icon: I, tone, to, under, children }: { name: ReactNode; icon?: Icon; tone?: "in" | "out" | "warn" | "bad"; to?: string; under?: ReactNode; children: ReactNode }) {
  const inside = (
    <>
      <span className="name">
        {I && (
          <span className={`sign${tone ? ` t-${tone}` : ""}`}>
            <I size={17} aria-hidden />
          </span>
        )}
        {name}
      </span>
      <span>
        <span className="value big">{children}</span>
        <br />
        <span className="under">{under ?? "\u00a0"}</span>
      </span>
    </>
  );
  return to ? (
    <A to={to} className="tile">
      {inside}
    </A>
  ) : (
    <div className="tile">{inside}</div>
  );
}

/** A table that a phone shows as one block per line: the name on top, below it each number with its heading. */
export function Fold({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const table = box.current?.querySelector("table");
    const names = [...(table?.tHead?.rows[0]?.cells ?? [])].map((c) => c.textContent ?? "");
    for (const row of table?.tBodies[0]?.rows ?? []) [...row.cells].forEach((c, i) => (c.dataset.name = names[i] ?? ""));
  });
  return (
    <div className="scroll fold" ref={box}>
      {children}
    </div>
  );
}

/** Codes are never broken over two lines. */
export const L = ({ children }: { children: ReactNode }) => <span className="code">{children}</span>;

/** The real square pattern of a carton or a badge. */
export const Tag = ({ of, number, side = 96 }: { of: "carton" | "badge"; number: number; side?: number }) => (
  <img src={`/api/tag/${of}/${number}`} width={side} height={side} alt={`Square pattern ${number}`} className="tag" />
);

export function More({ onMore, busy }: { onMore: () => void; busy?: boolean }) {
  return (
    <B wide look="quiet" run={onMore} disabled={busy}>
      Show older
    </B>
  );
}
