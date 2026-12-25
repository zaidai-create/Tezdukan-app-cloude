/** Messages that ring this device even when the app is closed. Needs a safe address and the person's yes. */
import { post } from "./api.ts";

const bytes = (text: string) => {
  const plain = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(plain, (c) => c.charCodeAt(0));
};
const worker = () => ("serviceWorker" in navigator && "PushManager" in window ? navigator.serviceWorker.getRegistration() : Promise.resolve(undefined));

export async function rings(): Promise<"on" | "off" | "never"> {
  const w = await worker();
  if (!w) return "never";
  return (await w.pushManager.getSubscription()) ? "on" : "off";
}
export async function ringHere(key: string): Promise<void> {
  const w = await worker();
  if (!w) throw new Error("This browser cannot ring from here.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("The browser was told not to show messages. Change it in its settings for this page.");
  const s = await w.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await post("/api/push", s.toJSON());
  await post("/api/push/test");
}
export async function ringNoMore(): Promise<void> {
  const s = await (await worker())?.pushManager.getSubscription();
  if (!s) return;
  await post("/api/push/off", { endpoint: s.endpoint });
  await s.unsubscribe();
}
