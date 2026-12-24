import { language, t } from "./say.ts";

/** What the server refused, in words for the person in front of the screen. */
export class Refused extends Error {
  code: string;
  status: number;
  detail: Record<string, unknown>;
  constructor(code: string, message: string, status: number, detail: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export const LOST = "lost";
const signedOut = new Set<() => void>();
export const onSignedOut = (f: () => void) => (signedOut.add(f), () => void signedOut.delete(f));

/** Phones open the warehouse computer by its plain address, where `crypto.randomUUID` does not exist. */
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<any> {
  const file = body instanceof FormData;
  const headers: Record<string, string> = { "X-From": "wi", "X-Lang": language() };
  if (body !== undefined && !file) headers["Content-Type"] = "application/json";
  if (method === "POST") headers["X-Request-Key"] = uuid();
  const init: RequestInit = { method, headers, signal, credentials: "same-origin", body: body === undefined ? undefined : file ? body : JSON.stringify(body) };
  // The basement has bad reception. The same request may be sent again: it carries a key, and the server does nothing twice.
  for (let n = 0; ; n++) {
    let answer: Response;
    try {
      answer = await fetch(path, init);
    } catch (e) {
      if (signal?.aborted) throw e;
      if (n >= (method === "GET" ? 1 : 3)) throw new Refused(LOST, t("The warehouse computer does not answer. Nothing was lost; try again.", "گودام کا کمپیوٹر جواب نہیں دے رہا۔ کچھ ضائع نہیں ہوا؛ دوبارہ کوشش کریں۔"), 0);
      await wait([400, 1500, 4000][n] ?? 4000);
      continue;
    }
    const kind = answer.headers.get("content-type") ?? "";
    const data = kind.includes("json") ? await answer.json() : null;
    if (answer.ok) return data;
    const error = data?.error ?? { code: "broken", message: t("Something went wrong here. Please try again.", "یہاں کچھ خرابی ہوئی۔ دوبارہ کوشش کریں۔"), detail: {} };
    if (answer.status === 401 && error.code === "WI001" && !path.startsWith("/api/sign-in")) for (const f of signedOut) f();
    throw new Refused(error.code, error.message, answer.status, error.detail ?? {});
  }
}

export const get = <T = any>(path: string, signal?: AbortSignal): Promise<T> => send("GET", path, undefined, signal);
export const post = <T = any>(path: string, body: unknown = {}): Promise<T> => send("POST", path, body);
export const put = <T = any>(path: string, body: unknown = {}): Promise<T> => send("PUT", path, body);
export const drop = (path: string): Promise<any> => send("DELETE", path);

/** One of the actions that change records. Each is a rule in the database, and each is written in the book. */
export const act = <T = any>(name: string, values: Record<string, unknown> = {}): Promise<T> => post(`/api/do/${name}`, values);
