import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { get, LOST, Refused } from "./api.ts";

/** What the screens show, fetched once for all who need it and fetched again when the warehouse changes. */
interface Entry {
  data?: any;
  error?: Refused;
  at: number;
  busy: boolean;
  again: boolean;
  who: Set<() => void>;
  shown: Shown<any>;
}
export interface Shown<T> {
  data: T | undefined;
  error: Refused | undefined;
  busy: boolean;
}

const store = new Map<string, Entry>();
const NOTHING: Shown<any> = { data: undefined, error: undefined, busy: false };

function entry(path: string): Entry {
  let e = store.get(path);
  if (!e) store.set(path, (e = { at: 0, busy: false, again: false, who: new Set(), shown: { data: undefined, error: undefined, busy: true } }));
  return e;
}

function tell(e: Entry) {
  e.shown = { data: e.data, error: e.error, busy: e.busy };
  for (const f of e.who) f();
}

export async function load(path: string): Promise<void> {
  const e = entry(path);
  if (e.busy) return void (e.again = true);
  e.busy = true;
  tell(e);
  try {
    e.data = await get(path);
    e.error = undefined;
  } catch (x) {
    e.error = x instanceof Refused ? x : new Refused("broken", String(x), 0);
    // When the line is cut the last known state stays on the screen; a banner says so.
    if (e.error.code !== LOST) e.data = undefined;
  }
  e.at = Date.now();
  e.busy = false;
  tell(e);
  if (e.again) {
    e.again = false;
    void load(path);
  }
}

export function useData<T = any>(path: string | null): Shown<T> & { reload: () => void } {
  const watch = useCallback(
    (f: () => void) => {
      if (!path) return () => {};
      const e = entry(path);
      e.who.add(f);
      if (Date.now() - e.at > 1000 && !e.busy) void load(path);
      return () => void e.who.delete(f);
    },
    [path],
  );
  const now = () => (path ? entry(path).shown : NOTHING);
  const shown = useSyncExternalStore(watch, now, now);
  return { ...(shown as Shown<T>), reload: () => path && void load(path) };
}

/** After an own action the screen should not wait for the next message from the server. */
export function refresh(part = "") {
  for (const [path, e] of store) {
    if (!path.startsWith(part)) continue;
    if (e.who.size) void load(path);
    else e.at = 0;
  }
}
/** Another person is here now: nothing of the last one stays. What a screen is waiting for keeps its ears. */
export function forget() {
  for (const [path, e] of store) {
    if (!e.who.size) store.delete(path);
    else {
      e.data = e.error = undefined;
      e.at = 0;
      e.shown = { data: undefined, error: undefined, busy: true };
    }
  }
}

// --- the open line to the warehouse computer --------------------------------------------------------------

export interface Floor {
  at: number;
  people: { id: number; x: number; y: number; carry: boolean; zone: string | null }[];
  places: { zone: string; people: number; carry: boolean }[];
}
type News = { floor: (f: Floor) => void; change: (kinds: string[]) => void };
const ears: { [K in keyof News]: Set<News[K]> } = { floor: new Set(), change: new Set() };
let line: EventSource | null = null;
let good = true;
const lineEars = new Set<() => void>();
let timer = 0;

const setLine = (now: boolean) => {
  if (now === good) return;
  good = now;
  for (const f of lineEars) f();
};

export function listen() {
  if (line) return;
  let lost = 0;
  line = new EventSource("/api/live");
  line.addEventListener("hello", () => {
    clearTimeout(lost);
    if (!good) refresh();
    setLine(true);
  });
  line.addEventListener("change", (m) => {
    const kinds: string[] = JSON.parse((m as MessageEvent).data);
    for (const f of ears.change) f(kinds);
    // Several things often happen at once (a dispatch is closed: ten entries). One look afterwards is enough.
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      for (const [path, e] of store) {
        if (!e.who.size) e.at = 0;
        else if (Date.now() - e.at > 900) void load(path);
        else window.setTimeout(() => e.who.size && void load(path), 1200);
      }
    }, 350);
  });
  line.addEventListener("floor", (m) => {
    const f: Floor = JSON.parse((m as MessageEvent).data);
    for (const ear of ears.floor) ear(f);
  });
  line.onerror = () => {
    clearTimeout(lost);
    lost = window.setTimeout(() => setLine(false), 4000);
    if (line?.readyState === EventSource.CLOSED) {
      line = null;
      window.setTimeout(listen, 5000);
    }
  };
}
export function hangUp() {
  line?.close();
  line = null;
}
export const useLine = () =>
  useSyncExternalStore(
    (f) => (lineEars.add(f), () => void lineEars.delete(f)),
    () => good,
  );

export function useNews<K extends keyof News>(kind: K, hear: News[K]) {
  const last = useRef(hear);
  last.current = hear;
  useEffect(() => {
    const f = ((x: any) => (last.current as any)(x)) as News[K];
    (ears[kind] as Set<News[K]>).add(f);
    return () => void (ears[kind] as Set<News[K]>).delete(f);
  }, [kind]);
}
