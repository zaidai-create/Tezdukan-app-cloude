/** What a phone shows that has become a camera of the godown. It was opened by the QR code; its key opens this
 *  one camera and nothing else. */
import { Camera, CameraOff, Check, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { keepPass, ownPass, type Pass, startEye, stopEye, useEye } from "../lib/eye.ts";
import { num } from "../lib/say.ts";
import { B } from "../ui/bits.tsx";
import type { DoorLine } from "../ui/eye-view.tsx";

const passOf = (hash: string): Pass | null => {
  const m = /^([0-9a-f-]{36})\.([\w-]{20,60})$/.exec(hash);
  return m ? { camera: m[1], key: m[2] } : null;
};

export function CamScreen({ hash }: { hash: string }) {
  const eye = useEye();
  const [pass] = useState(() => passOf(hash) ?? ownPass());
  const [about, setAbout] = useState<{ name: string; site: string; enabled: boolean; gate_line: DoorLine | null } | null>(null);
  const [wrong, setWrong] = useState("");
  const glass = useRef<HTMLVideoElement>(null);
  const [size, setSize] = useState<[number, number]>([16, 9]);
  useEffect(() => {
    document.title = "Camera";
    if (!pass) return;
    if (passOf(hash)) {
      keepPass(pass);
      // The key stays out of the address line, where somebody could read it over a shoulder.
      history.replaceState(null, "", "/cam");
    }
    void fetch(`/api/eye/${pass.camera}`, { headers: { "X-Key": pass.key }, credentials: "omit" })
      .then(async (r) => (r.ok ? setAbout(await r.json()) : setWrong(r.status === 401 ? "Another phone is this camera now. Scan a new code on the godown's computer." : "This camera is not known any more.")))
      .catch(() => setWrong("The godown's computer does not answer. Is this phone on the same Wi-Fi?"));
    return stopEye;
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (glass.current && glass.current.srcObject !== eye.stream) glass.current.srcObject = eye.stream;
  }, [eye.stream]);
  if (!pass) return <Says title="Scan the code first" text="On the godown's computer open Cameras, Add a camera, A phone. Then point this phone at the code there." />;
  if (wrong) return <Says title="This does not work" text={wrong} />;
  const on = eye.state === "on" || eye.state === "lost";
  return (
    <main className="cam">
      <div className="cam-view">
        <video ref={glass} muted playsInline autoPlay onLoadedMetadata={(e) => setSize([e.currentTarget.videoWidth || 16, e.currentTarget.videoHeight || 9])} />
        {on && (
          <svg viewBox={`0 0 ${size[0]} ${size[1]}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            {about?.gate_line && <line className="gate-line" strokeDasharray="10 9" x1={about.gate_line.a[0] * size[0]} y1={about.gate_line.a[1] * size[1]} x2={about.gate_line.b[0] * size[0]} y2={about.gate_line.b[1] * size[1]} />}
            {eye.seen?.people.map((p) => (
              <rect key={p.id} x={p.box[0] * size[0]} y={p.box[1] * size[1]} width={(p.box[2] - p.box[0]) * size[0]} height={(p.box[3] - p.box[1]) * size[1]} rx={10} fill="none" stroke={(p.carry ?? 0) >= 0.5 ? "#ffb020" : "#fff"} strokeWidth={3} vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
        )}
      </div>
      <div className="cam-foot">
        <div className="row">
          {on ? <Check color="#37cf94" aria-hidden /> : eye.state === "refused" || eye.state === "taken" ? <TriangleAlert color="#ffb020" aria-hidden /> : <Camera aria-hidden />}
          <span className="grow">
            <b>{about ? `${about.name}, ${about.site}` : "…"}</b>
            <br />
            <span className="soft small">
              {eye.state === "on"
                ? `Sending ${num(Math.round(eye.rate))} pictures a second. Keep this page open and the phone on its charger.`
                : eye.text || "Put the phone where it sees the door, then start."}
            </span>
          </span>
        </div>
        {on ? (
          <B icon={CameraOff} wide run={stopEye}>
            Stop
          </B>
        ) : (
          <B look="go" icon={Camera} wide disabled={!about?.enabled || eye.state === "starting"} run={() => startEye(pass, { back: true })}>
            {about && !about.enabled ? "This camera is switched off" : "Start the camera"}
          </B>
        )}
      </div>
    </main>
  );
}

const Says = ({ title, text }: { title: string; text: string }) => (
  <main className="cam">
    <div className="live-none">
      <CameraOff aria-hidden />
      <b>{title}</b>
      <span>{text}</span>
    </div>
  </main>
);
