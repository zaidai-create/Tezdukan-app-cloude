/** Takes pictures from the camera, shrinks them and sends them to the warehouse computer. It works beside the
 *  page, because a browser slows down the clock of a page that lies in the background, but not of a worker. */
interface Start {
  type: "start";
  camera: string;
  key: string;
  wide: number;
  gap: number;
  readable?: ReadableStream<VideoFrame>;
}
type Told = Start | { type: "picture"; picture: ImageBitmap; at: number } | { type: "stop" };

const me = self as unknown as { postMessage: (m: unknown) => void; onmessage: ((m: MessageEvent<Told>) => void) | null; close: () => void };
let job: Start | null = null;
let flying = 0;
let last = 0;
let hold = 0;
const paper = new OffscreenCanvas(16, 9);
const pen = paper.getContext("2d", { alpha: false });

const wanted = (now: number) => job && flying < 2 && now >= hold && now - last >= job.gap;

async function send(picture: ImageBitmap | VideoFrame, taken: number) {
  if (!job || !pen) return picture.close();
  const w = "displayWidth" in picture ? picture.displayWidth : picture.width;
  const h = "displayHeight" in picture ? picture.displayHeight : picture.height;
  const by = Math.min(1, job.wide / Math.max(w, h));
  paper.width = Math.round(w * by);
  paper.height = Math.round(h * by);
  pen.drawImage(picture, 0, 0, paper.width, paper.height);
  picture.close();
  flying++;
  last = taken;
  const now = job;
  try {
    const body = await paper.convertToBlob({ type: "image/jpeg", quality: 0.72 });
    const answer = await fetch(`/api/eye/${now.camera}`, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "image/jpeg", "X-From": "wi", "X-Key": now.key, "X-Age": String(Math.max(0, Math.round(performance.now() - taken))) },
      body,
      signal: AbortSignal.timeout(9000),
    });
    if (answer.ok) me.postMessage({ type: "sent", bytes: body.size, ...(await answer.json()) });
    else {
      const said = await answer.json().catch(() => null);
      hold = performance.now() + (answer.status === 409 ? 4000 : 1500);
      me.postMessage({ type: answer.status === 401 ? "taken" : "refused", text: said?.error?.message ?? "" });
      if (answer.status === 401) job = null;
    }
  } catch {
    hold = performance.now() + 1200;
    me.postMessage({ type: "lost" });
  } finally {
    flying--;
  }
}

async function follow(readable: ReadableStream<VideoFrame>) {
  const reader = readable.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done || !job) {
      value?.close();
      return void reader.cancel().catch(() => {});
    }
    const now = performance.now();
    if (wanted(now)) void send(value, now);
    else value.close();
  }
}

me.onmessage = (m) => {
  const told = m.data;
  if (told.type === "stop") {
    job = null;
    return me.close();
  }
  if (told.type === "picture") return void send(told.picture, performance.now());
  job = told;
  if (told.readable) return void follow(told.readable).finally(() => job && me.postMessage({ type: "ended" }));
  const beat = () => {
    if (!job) return;
    if (wanted(performance.now())) me.postMessage({ type: "ask" });
    setTimeout(beat, 25);
  };
  beat();
};
