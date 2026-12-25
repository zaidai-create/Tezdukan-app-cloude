/** This computer or this phone as a camera of the warehouse. It keeps running while other pages are looked at. */
import { useSyncExternalStore } from "react";
import type { Seen } from "../ui/eye-view.tsx";

export interface Eye {
  state: "off" | "starting" | "on" | "lost" | "taken" | "refused";
  camera: string | null;
  /** Why it does not run, in words. */
  text: string;
  /** Pictures a second that arrive at the warehouse computer. */
  rate: number;
  seen: Seen | null;
  stream: MediaStream | null;
}
const OFF: Eye = { state: "off", camera: null, text: "", rate: 0, seen: null, stream: null };
let eye: Eye = OFF;
const ears = new Set<() => void>();
const put = (more: Partial<Eye>) => {
  eye = { ...eye, ...more };
  for (const f of ears) f();
};
export const useEye = () =>
  useSyncExternalStore(
    (f) => (ears.add(f), () => void ears.delete(f)),
    () => eye,
  );

const KEY = "wi.eye";
export interface Pass {
  camera: string;
  key: string;
}
export function ownPass(): Pass | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return kept && typeof kept.camera === "string" && typeof kept.key === "string" ? kept : null;
  } catch {
    return null;
  }
}
export function keepPass(pass: Pass | null) {
  try {
    if (pass) localStorage.setItem(KEY, JSON.stringify(pass));
    else localStorage.removeItem(KEY);
  } catch {
    /* no storage: this camera runs until the page is closed */
  }
}

export const canBeCamera = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

let worker: Worker | null = null;
let awake: { release: () => Promise<void> } | null = null;
let glass: HTMLVideoElement | null = null;
let marks: number[] = [];

async function stayAwake() {
  if (eye.state === "off" || document.visibilityState !== "visible") return;
  awake = await (navigator as any).wakeLock?.request("screen").catch(() => null);
}
document.addEventListener("visibilitychange", () => void stayAwake());

export function stopEye() {
  worker?.postMessage({ type: "stop" });
  worker = null;
  for (const x of eye.stream?.getTracks() ?? []) x.stop();
  glass = null;
  marks = [];
  void awake?.release().catch(() => {});
  awake = null;
  put(OFF);
}

const WHY: Record<string, string> = {
  NotAllowedError: "The browser may not use the camera. Tap the lock or camera sign beside the address, allow the camera, then try again.",
  NotFoundError: "No camera was found on this device.",
  NotReadableError: "Another program is using the camera. Close it, then try again.",
  OverconstrainedError: "This camera cannot be used.",
};

export async function startEye(pass: Pass, how: { back?: boolean; device?: string } = {}) {
  stopEye();
  put({ state: "starting", camera: pass.camera });
  if (!canBeCamera()) return put({ state: "refused", text: "This address is not safe enough for the camera. Open the link that begins with https." });
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 }, ...(how.device ? { deviceId: { exact: how.device } } : how.back ? { facingMode: { ideal: "environment" } } : {}) },
    });
  } catch (e) {
    return put({ state: "refused", text: WHY[(e as Error).name] ?? "The camera could not be started." });
  }
  const track = stream.getVideoTracks()[0];
  put({ stream });
  worker = new Worker(new URL("./eye-worker.ts", import.meta.url), { type: "module" });
  const mine = worker;
  mine.onmessage = (m) => {
    if (worker !== mine) return;
    const x = m.data;
    if (x.type === "ask") {
      if (glass && glass.readyState >= 2)
        void createImageBitmap(glass)
          .then((picture) => mine.postMessage({ type: "picture", picture, at: 0 }, [picture]))
          .catch(() => {});
    } else if (x.type === "sent") {
      const now = performance.now();
      marks = [...marks.filter((t) => now - t < 3000), now];
      put({ state: "on", text: "", seen: x.seen ?? null, rate: marks.length / Math.max(1, Math.min(3, (now - marks[0]) / 1000)) });
    } else if (x.type === "lost") put({ state: "lost", text: "The warehouse computer does not answer. Trying again." });
    else if (x.type === "refused") put({ state: "lost", text: x.text });
    else if (x.type === "taken") {
      const text = x.text;
      stopEye();
      put({ state: "taken", text });
    } else if (x.type === "ended") put({ state: "refused", text: "The camera stopped." });
  };
  track.onended = () => worker === mine && put({ state: "refused", text: "The camera was taken away or switched off." });
  const start = { type: "start", camera: pass.camera, key: pass.key, wide: 1280, gap: 95 };
  const Processor = (globalThis as any).MediaStreamTrackProcessor;
  // Phones turn the picture when they are turned; only the video element knows about that everywhere.
  if (Processor && !how.back) {
    const { readable } = new Processor({ track, maxBufferSize: 1 });
    mine.postMessage({ ...start, readable }, [readable]);
  } else {
    glass = document.createElement("video");
    glass.muted = true;
    glass.playsInline = true;
    glass.srcObject = stream;
    await glass.play().catch(() => {});
    mine.postMessage(start);
  }
  void stayAwake();
}
