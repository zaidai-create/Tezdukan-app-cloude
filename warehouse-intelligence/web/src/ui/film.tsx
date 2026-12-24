/** Clips from the cameras. The box around a person is drawn over the film; the film itself is never changed. */
import { CameraOff, LoaderCircle, Play, SquareDashed } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useNews } from "../lib/data.ts";
import { clock, clockSeconds, date, t } from "../lib/say.ts";

export interface View {
  camera_id: string;
  camera: string;
  score: number;
  track: [number, number, number, number, number, number][];
  started_at: string;
  ended_at: string;
  snapshot_id: string | null;
  strip_id: string | null;
  clip_id: string | null;
  snapshot: string | null;
  strip: string | null;
  clip: string | null;
  snapshot_at: string | null;
  clip_from: string | null;
}

/** Follows the person through the film. */
function Follow({ video, view }: { video: React.RefObject<HTMLVideoElement | null>; view: View }) {
  const box = useRef<SVGRectElement>(null);
  useEffect(() => {
    let frame = 0;
    const lead = view.clip_from ? (Date.parse(view.started_at) - Date.parse(view.clip_from)) / 1000 : 0;
    const tr = view.track;
    const draw = () => {
      const v = video.current;
      const r = box.current;
      if (v && r && tr.length) {
        const s = v.currentTime - lead;
        const i = tr.findIndex((p) => p[0] >= s);
        const near = s >= tr[0][0] - 0.4 && s <= tr[tr.length - 1][0] + 0.4;
        if (near) {
          const b = tr[i < 0 ? tr.length - 1 : i];
          const a = tr[Math.max(0, (i < 0 ? tr.length : i) - 1)];
          const f = b[0] > a[0] ? Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0]))) : 1;
          const at = [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * f);
          r.setAttribute("x", String(at[0] * 1600));
          r.setAttribute("y", String(at[1] * 900));
          r.setAttribute("width", String((at[2] - at[0]) * 1600));
          r.setAttribute("height", String((at[3] - at[1]) * 900));
        }
        r.style.opacity = near ? "1" : "0";
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [video, view]);
  return (
    <svg className="over" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <rect ref={box} className="frame-box" rx="6" style={{ opacity: 0 }} />
    </svg>
  );
}

/** A film of one movement: runs by itself, without sound, again and again. */
export function MovementFilm({ view, auto = true, children }: { view: View; auto?: boolean; children?: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null);
  const [broken, setBroken] = useState(false);
  const [boxed, setBoxed] = useState(true);
  useEffect(() => setBroken(false), [view.clip_id]);
  const ready = view.clip === "ready" && !broken;
  const still = view.snapshot === "ready" ? `/api/evidence/${view.snapshot_id}` : view.strip === "ready" ? `/api/evidence/${view.strip_id}` : null;
  return (
    <figure className="film">
      {ready ? (
        <>
          <video key={view.clip_id} ref={video} src={`/api/evidence/${view.clip_id}`} poster={still ?? undefined} autoPlay={auto} loop muted playsInline controls={!auto} preload={auto ? "auto" : "metadata"} onError={() => setBroken(true)} />
          {boxed && view.track.length > 0 && <Follow video={video} view={view} />}
          {view.track.length > 0 && (
            <button type="button" className="film-tool" onClick={() => setBoxed(!boxed)} aria-pressed={boxed} aria-label={t("Show the box", "خانہ دکھائیں")}>
              <SquareDashed size={18} aria-hidden />
            </button>
          )}
        </>
      ) : still ? (
        <img src={still} alt={t(`Picture from ${view.camera}`, `${view.camera} کی تصویر`)} />
      ) : (
        <Missing waiting={view.clip === "wanted"} />
      )}
      <figcaption className="caption">
        <span className="grow">{view.camera}</span>
        <span className="n">{clockSeconds(view.started_at)}</span>
      </figcaption>
      {children}
    </figure>
  );
}

function Missing({ waiting }: { waiting?: boolean }) {
  return (
    <div className="film-none">
      {waiting ? <LoaderCircle className="spin" aria-hidden /> : <CameraOff aria-hidden />}
      <span>{waiting ? t("The film is being fetched", "فلم لائی جا رہی ہے") : t("There is no film of this moment", "اس لمحے کی فلم موجود نہیں")}</span>
    </div>
  );
}

export interface Proof {
  id: string;
  kind: string;
  state: string;
  camera: string | null;
  from?: string | null;
  from_at?: string | null;
}
/** One clip or picture that belongs to an event. A film that is still being fetched appears by itself. */
export function ProofFilm({ of }: { of: Proof }) {
  const [state, setState] = useState(of.state);
  const [play, setPlay] = useState(false);
  useEffect(() => setState(of.state), [of.state]);
  useNews("change", (kinds) => {
    if (kinds.includes("evidence_ready") && state === "wanted")
      void fetch(`/api/evidence/${of.id}/about`)
        .then((r) => r.json())
        .then((x: { state: string }) => setState(x.state))
        .catch(() => {});
  });
  const from = of.from ?? of.from_at;
  return (
    <figure className="film">
      {state !== "ready" ? (
        <Missing waiting={state === "wanted"} />
      ) : of.kind === "clip" ? (
        play ? (
          <video src={`/api/evidence/${of.id}`} controls autoPlay loop muted playsInline />
        ) : (
          <>
            <video src={`/api/evidence/${of.id}#t=1.5`} preload="metadata" muted playsInline tabIndex={-1} />
            <button type="button" className="play" onClick={() => setPlay(true)} aria-label={t("Play", "چلائیں")}>
              <span>
                <Play aria-hidden />
              </span>
            </button>
          </>
        )
      ) : (
        <img src={`/api/evidence/${of.id}`} alt={of.camera ?? ""} loading="lazy" />
      )}
      {!play && (
        <figcaption className="caption">
          <span className="grow">{of.camera}</span>
          {from && <span className="n">{`${date(from)} ${clock(from)}`}</span>}
        </figcaption>
      )}
    </figure>
  );
}
export const Films = ({ of }: { of: Proof[] }) =>
  of.length ? (
    <div className="films">
      {of.map((p) => (
        <ProofFilm key={p.id} of={p} />
      ))}
    </div>
  ) : null;

export function Thumb({ id, ready }: { id: string | null | undefined; ready: boolean }) {
  return <span className="thumb">{id && ready ? <img src={`/api/evidence/${id}`} alt="" loading="lazy" /> : null}</span>;
}
