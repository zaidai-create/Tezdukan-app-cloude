/** All cameras, connecting a new one, and one camera with its door line. */
import { ArrowLeftRight, Camera, Cctv, Check, CloudUpload, Film, Laptop, type LucideIcon, Network, PencilRuler, Plus, Power, QrCode, RefreshCw, Smartphone } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { post, put } from "../lib/api.ts";
import { refresh, useData } from "../lib/data.ts";
import { canBeCamera, keepPass, ownPass, startEye, stopEye, useEye } from "../lib/eye.ts";
import { useMay } from "../lib/me.tsx";
import { A, go, useTitle } from "../lib/route.tsx";
import { lasting, moment, num } from "../lib/say.ts";
import { cameraStatus } from "../lib/words.ts";
import { B, BA, Card, Cell, Field, Head, In, Load, NumIn, Note, Sheet, Status, Switch } from "../ui/bits.tsx";
import { type DoorLine, type EyeCamera, LiveEye, useLooks } from "../ui/eye-view.tsx";

interface CameraRow extends EyeCamera {
  kind: "dahua" | "rtsp" | "device" | "file";
  enabled: boolean;
  places: string[];
  fps: number | null;
  since: string | null;
}
interface CameraPage extends CameraRow {
  main_url?: string;
  sub_url?: string;
  detail?: string | null;
  read_tags: boolean;
  zones: { zone: string; name: string; shape: [number, number][] }[];
  floor_points: [number, number, number, number][] | null;
  gaps: { status: string; from_at: string; to_at: string | null }[];
  today: { movements: number; last: string | null };
}
const SORT: Record<CameraRow["kind"], string> = { dahua: "From your recorder", rtsp: "Network camera", device: "Phone or computer", file: "A recording" };

export function CamerasScreen() {
  useTitle("Cameras");
  const may = useMay();
  return (
    <div className="page">
      <Head title="Cameras" under="What the system can see right now">
        {may("camera.manage") && (
          <BA to="/cameras/new" look="go" icon={Plus}>
            Add a camera
          </BA>
        )}
      </Head>
      <Load<CameraRow[]> path="/api/cameras">{(rows) => (rows.length ? <Wall of={rows} /> : <ConnectWays />)}</Load>
    </div>
  );
}

function Wall({ of: rows }: { of: CameraRow[] }) {
  const on = rows.filter((c) => c.enabled);
  const looks = useLooks(
    on.map((c) => c.id),
    on.length > 4 ? 3 : 8,
  );
  return (
    <div className="eyes">
      {rows.map((c) => {
        const s = cameraStatus(c.enabled ? c.status : null);
        return (
          <A key={c.id} to={`/cameras/${c.id}`} className="stack tight">
            {c.enabled ? <LiveEye of={c} looks={looks} /> : <div className="live" />}
            <span className="row">
              <b className="grow">{c.name}</b>
              {c.enabled ? (
                <Status tone={s.tone} icon={s.icon}>
                  {s.text}
                </Status>
              ) : (
                <Status>Switched off</Status>
              )}
            </span>
            <span className="small soft">
              {SORT[c.kind]}
              {c.is_gate && " · watches the door"}
            </span>
          </A>
        );
      })}
    </div>
  );
}

// --- connecting ---------------------------------------------------------------------------------------------------

type Sort = "here" | "phone" | "film" | "recorder" | "address";

export function ConnectScreen() {
  useTitle("Add a camera");
  return (
    <div className="page">
      <Head to="/cameras" title="Add a camera" under="Choose what you have at hand" />
      <ConnectWays />
    </div>
  );
}

const Way = ({ icon: I, name, text, run }: { icon: LucideIcon; name: string; text: string; run: () => void }) => (
  <button type="button" className="way-card" onClick={run}>
    <span className="sign">
      <I size={22} aria-hidden />
    </span>
    <b>{name}</b>
    <span>{text}</span>
  </button>
);

export function ConnectWays() {
  const [sort, setSort] = useState<Sort | null>(null);
  const close = () => setSort(null);
  return (
    <>
      <div className="ways">
        <Way icon={Laptop} name="This computer" text="The camera in or on this computer. The quickest way to try it." run={() => setSort("here")} />
        <Way icon={Smartphone} name="A phone" text="Any phone on the same Wi-Fi. Scan a code, put it at the door." run={() => setSort("phone")} />
        <Way icon={Film} name="A film from your CCTV" text="Export a clip from DMSS or your recorder. It plays here as if it happened now." run={() => setSort("film")} />
        <Way icon={Cctv} name="Your CCTV recorder" text="Dahua recorders and cameras on this network, live." run={() => setSort("recorder")} />
      </div>
      <button type="button" className="link small" onClick={() => setSort("address")}>
        I know the address of a camera (rtsp or http)
      </button>
      {sort === "here" && <Here onClose={close} />}
      {sort === "phone" && <Phone onClose={close} />}
      {sort === "film" && <FilmIn onClose={close} />}
      {sort === "recorder" && <Recorder onClose={close} />}
      {sort === "address" && <Address onClose={close} />}
    </>
  );
}

const goodName = (name: string, otherwise: string) => name.trim() || otherwise;

function NameAndDoor({ name, onName, gate, onGate }: { name: string; onName: (s: string) => void; gate: boolean; onGate: (b: boolean) => void }) {
  return (
    <>
      <Field name="What does it look at?" hint="The name you want to see on the screen">
        <In value={name} onText={onName} placeholder="Main door" autoFocus />
      </Field>
      <Switch on={gate} onSwitch={onGate}>
        <b>Goods pass here to go in or out</b>
        <br />
        <span className="small soft">Then it counts what crosses the door line.</span>
      </Switch>
    </>
  );
}

function Here({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [gate, setGate] = useState(true);
  if (!canBeCamera())
    return (
      <Sheet title="This computer" onClose={onClose}>
        <Note tone="warn">A browser lets a page use the camera only on a safe address. On the godown's computer itself open http://localhost:8080.</Note>
      </Sheet>
    );
  return (
    <Sheet title="This computer as a camera" onClose={onClose}>
      <NameAndDoor name={name} onName={setName} gate={gate} onGate={setGate} />
      <p className="small soft">The browser asks whether the page may use the camera: choose Allow. The pictures go only to the godown's computer.</p>
      <B
        look="go"
        wide
        icon={Camera}
        run={async () => {
          const made = await post<{ camera: CameraPage; key: string }>("/api/camera/device", { name: goodName(name, "This computer"), is_gate: gate });
          const pass = { camera: made.camera.id, key: made.key };
          keepPass(pass);
          await startEye(pass);
          refresh();
          onClose();
          go(gate ? `/cameras/${made.camera.id}` : "/");
        }}
      >
        Start the camera
      </B>
    </Sheet>
  );
}

interface Invitation {
  key: string;
  url: string | null;
  qr: string[] | null;
}
function Phone({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [gate, setGate] = useState(true);
  const [made, setMade] = useState<{ id: string; invitation: Invitation } | null>(null);
  if (made) return <Invite camera={made.id} first={made.invitation} onClose={onClose} />;
  return (
    <Sheet title="A phone as a camera" onClose={onClose}>
      <NameAndDoor name={name} onName={setName} gate={gate} onGate={setGate} />
      <B
        look="go"
        wide
        icon={QrCode}
        run={async () => {
          const { camera } = await post<{ camera: CameraPage }>("/api/camera/device", { name: goodName(name, "Phone"), is_gate: gate });
          setMade({ id: camera.id, invitation: await post<Invitation>(`/api/camera/${camera.id}/key`) });
          refresh();
        }}
      >
        Show the code
      </B>
    </Sheet>
  );
}

function Invite({ camera, first, onClose }: { camera: string; first: Invitation; onClose: () => void }) {
  const { data } = useData<CameraPage>(`/api/camera/${camera}`);
  useEffect(() => {
    const again = window.setInterval(() => refresh(`/api/camera/${camera}`), 2500);
    return () => clearInterval(again);
  }, [camera]);
  const there = data?.status === "ok";
  return (
    <Sheet title={there ? "The phone is connected" : "Scan this with the phone"} onClose={onClose}>
      {there ? (
        <>
          <Note tone="good" icon={Check}>
            {data.name} sends its picture. Now check where the door line lies.
          </Note>
          <BA to={`/cameras/${camera}`} look="go" wide>
            To the door line
          </BA>
        </>
      ) : first.qr ? (
        <>
          <Qr of={first.qr} />
          <ul className="steps">
            <Step>Phone and computer must be on the same Wi-Fi.</Step>
            <Step>Open the phone's camera, point it at the code and tap the link.</Step>
            <Step>The phone warns about the connection, because your own computer made its safety paper and no company did. Tap Advanced, then Proceed.</Step>
            <Step>Tap Start the camera and Allow.</Step>
          </ul>
          <details>
            <summary className="link small">The page does not open on the phone</summary>
            <p className="small soft" style={{ marginTop: 8 }}>
              Windows asks once whether other devices may reach this program: allow it for private and public networks. Some Wi-Fi routers keep phones apart from computers ("guest network", "AP isolation"): use the main Wi-Fi, or the phone's own hotspot. The address is {first.url?.split("#")[0]}
            </p>
          </details>
        </>
      ) : (
        <Note tone="warn">Phones can only be used as cameras when this computer has a safe address (https). Start the system with the START file, then it makes one by itself.</Note>
      )}
    </Sheet>
  );
}
const Step = ({ children }: { children: ReactNode }) => (
  <li className="plain">
    <Check aria-hidden />
    <span>{children}</span>
  </li>
);

function Qr({ of: rows }: { of: string[] }) {
  const n = rows.length;
  const path = rows.map((r, y) => [...r].map((v, x) => (v === "1" ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("");
  return (
    <svg className="qr" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label="Code for the phone">
      <path d={path} fill="#07100b" />
    </svg>
  );
}

function FilmIn({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [gate, setGate] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  return (
    <Sheet title="A film from your CCTV" onClose={onClose}>
      <p className="soft">In DMSS open Playback, cut the clip and export it. Any film from a phone works as well. It is played again and again, and everything it shows counts as happening now, so use it only to try the system out.</p>
      <input ref={pick} type="file" accept="video/*,.dav,.mkv,.avi" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <B icon={CloudUpload} wide run={() => pick.current?.click()}>
        {file ? `${file.name} (${num(Math.round(file.size / 1e5) / 10)} MB)` : "Choose the film"}
      </B>
      <NameAndDoor name={name} onName={setName} gate={gate} onGate={setGate} />
      <B
        look="go"
        wide
        disabled={!file}
        run={async () => {
          const form = new FormData();
          form.set("file", file as File);
          form.set("name", goodName(name, "Film"));
          form.set("is_gate", String(gate));
          const { camera } = await post<{ camera: CameraPage }>("/api/camera/film", form);
          refresh();
          onClose();
          go(`/cameras/${camera.id}`);
        }}
      >
        Play it
      </B>
    </Sheet>
  );
}

interface Channel {
  channel: number;
  name: string;
  main_url: string;
  sub_url: string;
  used_by: string | null;
}
function Recorder({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState({ host: "", user: "admin", password: "" });
  const [port, setPort] = useState<number | null>(80);
  const [found, setFound] = useState<{ host: string; dahua: boolean; known: boolean }[] | null>(null);
  const [box, setBox] = useState<{ model: string | null; channels: Channel[] } | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  if (box)
    return (
      <Sheet title={box.model ? `Recorder ${box.model}` : "Your recorder"} onClose={onClose}>
        <p className="soft">Choose the cameras the system should watch.</p>
        <div className="list card flush">
          {box.channels.map((c) => (
            <button
              key={c.channel}
              type="button"
              disabled={!!c.used_by}
              aria-pressed={chosen.has(c.channel)}
              onClick={() => {
                const next = new Set(chosen);
                if (!next.delete(c.channel)) next.add(c.channel);
                setChosen(next);
              }}
            >
              <span className="grow">
                <b>{c.name}</b>
                <br />
                <span className="small soft">{c.used_by ? `Already here as ${c.used_by}` : `Channel ${c.channel}`}</span>
              </span>
              {chosen.has(c.channel) && <Check aria-hidden />}
            </button>
          ))}
        </div>
        <B
          look="go"
          wide
          disabled={!chosen.size}
          run={async () => {
            await post("/api/cameras", { cameras: box.channels.filter((c) => chosen.has(c.channel)).map((c) => ({ name: c.name, main_url: c.main_url, sub_url: c.sub_url, channel: c.channel, is_gate: false, read_tags: false })) });
            refresh();
            onClose();
            go("/cameras");
          }}
        >
          Watch {num(chosen.size)} of them
        </B>
      </Sheet>
    );
  return (
    <Sheet title="Your CCTV recorder" onClose={onClose}>
      <p className="soft">The recorder and this computer must be on the same network. The password stays on this computer.</p>
      <B icon={Network} run={async () => setFound(await post("/api/cameras/find"))}>
        Look for it
      </B>
      {found &&
        (found.length ? (
          <div className="ideas">
            {found.map((f) => (
              <button key={f.host} type="button" onClick={() => setV({ ...v, host: f.host })}>
                {f.host}
                {f.dahua && " · Dahua"}
              </button>
            ))}
          </div>
        ) : (
          <Note>Nothing was found. In DMSS the address stands under Device details.</Note>
        ))}
      <Field name="Address">
        <In value={v.host} onText={(host) => setV({ ...v, host })} placeholder="192.168.1.108" inputMode="decimal" />
      </Field>
      <div className="fields">
        <Field name="User">
          <In value={v.user} onText={(user) => setV({ ...v, user })} />
        </Field>
        <Field name="Password">
          <In value={v.password} onText={(password) => setV({ ...v, password })} type="password" />
        </Field>
        <Field name="Port of its web page">
          <NumIn value={port} onNum={setPort} least={1} />
        </Field>
      </div>
      <B look="go" wide disabled={!v.host.trim() || !v.password} run={async () => setBox(await post("/api/recorder", { ...v, host: v.host.trim(), http_port: port ?? 80 }))}>
        Connect
      </B>
    </Sheet>
  );
}

function Address({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [gate, setGate] = useState(true);
  const [url, setUrl] = useState("");
  const [size, setSize] = useState<{ width: number; height: number; fps: number } | null>(null);
  return (
    <Sheet title="The address of a camera" onClose={onClose}>
      <Field name="Address" hint="Camera apps for phones, such as IP Webcam, show one too">
        <In value={url} onText={(s) => (setUrl(s), setSize(null))} placeholder="rtsp://user:password@192.168.1.20:554/…" />
      </Field>
      <NameAndDoor name={name} onName={setName} gate={gate} onGate={setGate} />
      {size && (
        <Note tone="good" icon={Check}>
          A picture came: {size.width} × {size.height}, {num(size.fps)} a second.
        </Note>
      )}
      <div className="row wrap">
        <B disabled={!url.trim()} run={async () => setSize(await post("/api/cameras/try", { url: url.trim() }))}>
          Try it
        </B>
        <B
          look="go"
          disabled={!url.trim()}
          run={async () => {
            const camera = await post<CameraPage>("/api/camera", { name: goodName(name, "Camera"), main_url: url.trim(), is_gate: gate, read_tags: false });
            refresh();
            onClose();
            go(`/cameras/${camera.id}`);
          }}
        >
          Add it
        </B>
      </div>
    </Sheet>
  );
}

// --- one camera ----------------------------------------------------------------------------------------------------------

export function CameraScreen({ id }: { id: string }) {
  return (
    <div className="page">
      <Load<CameraPage> path={`/api/camera/${id}`} lines={7}>
        {(c) => <One c={c} />}
      </Load>
    </div>
  );
}

function One({ c }: { c: CameraPage }) {
  useTitle(c.name);
  const may = useMay();
  const eye = useEye();
  const looks = useLooks([c.id], 12);
  const [drawing, setDrawing] = useState(false);
  const [invite, setInvite] = useState<Invitation | null>(null);
  const s = cameraStatus(c.status);
  const own = ownPass()?.camera === c.id;
  const change = (more: Partial<CameraPage>) => put(`/api/camera/${c.id}`, { name: c.name, is_gate: c.is_gate, read_tags: c.read_tags, enabled: c.enabled, ...more }).then(() => refresh());
  const draw = (gate_line: DoorLine) => put(`/api/camera/${c.id}/drawing`, { zones: c.zones.map((z) => ({ zone: z.zone, shape: z.shape })), gate_line, floor_points: c.floor_points }).then(() => refresh());
  return (
    <>
      <Head to="/cameras" title={c.name} under={`${SORT[c.kind]}${c.is_gate ? " · watches the door" : ""}`}>
        {may("camera.manage") && c.is_gate && (
          <>
            <B look="go" icon={PencilRuler} run={() => setDrawing(true)}>
              Door line
            </B>
            {c.gate_line && (
              <B icon={ArrowLeftRight} run={() => draw(turned(c.gate_line as DoorLine))} done="Turned around">
                Swap in and out
              </B>
            )}
          </>
        )}
      </Head>
      <div className="two">
        <LiveEye of={c} looks={looks} />
        <div className="stack wide">
          <div className="label">
            <div className="cells">
              <Cell long name="State">
                <Status tone={s.tone} icon={s.icon}>
                  {c.enabled ? s.text : "Switched off"}
                </Status>
              </Cell>
              <Cell long name="Pictures a second">
                {c.fps ? num(c.fps) : "–"}
              </Cell>
            </div>
            <div className="cells">
              <Cell long name="Carries seen in 24 hours">
                {num(c.today.movements)}
              </Cell>
              <Cell long name="Last one">
                {moment(c.today.last)}
              </Cell>
            </div>
          </div>
          {c.kind === "file" && <Note tone="warn">This is a recording that plays again and again. What it shows did not happen today.</Note>}
          {own && (
            <Card title="This computer is the camera">
              <div className="row wrap">
                <span className="grow">{eye.state === "on" ? `Sending ${num(Math.round(eye.rate))} pictures a second. Leave this page open.` : eye.text || "It is not running."}</span>
                {eye.state === "on" ? (
                  <B small run={stopEye}>
                    Stop
                  </B>
                ) : (
                  <B small look="go" icon={Camera} run={() => startEye(ownPass() as { camera: string; key: string })}>
                    Start
                  </B>
                )}
              </div>
            </Card>
          )}
          {may("camera.manage") && (
            <div className="row wrap">
              {c.kind === "device" && !own && (
                <B icon={QrCode} run={async () => setInvite(await post<Invitation>(`/api/camera/${c.id}/key`))}>
                  Connect a phone again
                </B>
              )}
              {c.kind === "device" && !own && canBeCamera() && (
                <B
                  icon={Laptop}
                  run={async () => {
                    const { key } = await post<Invitation>(`/api/camera/${c.id}/key`);
                    keepPass({ camera: c.id, key });
                    await startEye({ camera: c.id, key });
                  }}
                >
                  Use this computer
                </B>
              )}
              <B icon={Power} run={() => change({ enabled: !c.enabled })} done={c.enabled ? "Switched off" : "Switched on"}>
                {c.enabled ? "Switch off" : "Switch on"}
              </B>
              <B icon={RefreshCw} look="quiet" run={() => change({ is_gate: !c.is_gate })}>
                {c.is_gate ? "Goods do not pass here" : "Goods pass here"}
              </B>
            </div>
          )}
          {c.gaps.length > 0 && (
            <Card title="When it could not see" flush>
              <ul className="list">
                {c.gaps.slice(0, 6).map((g) => (
                  <li key={g.from_at}>
                    <span className="grow">
                      <b>{cameraStatus(g.status).text}</b>
                      <br />
                      <span className="small soft">{moment(g.from_at)}</span>
                    </span>
                    <span className="n">{g.to_at ? lasting((Date.parse(g.to_at) - Date.parse(g.from_at)) / 60_000) : "until now"}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      {drawing && <LineSheet c={c} onClose={() => setDrawing(false)} onSave={draw} />}
      {invite && <Invite camera={c.id} first={invite} onClose={() => setInvite(null)} />}
    </>
  );
}

const turned = (l: DoorLine): DoorLine => {
  // The point that marks the inside goes to the other side of the line.
  const [dx, dy] = [l.b[0] - l.a[0], l.b[1] - l.a[1]];
  const long = dx * dx + dy * dy || 1;
  const f = ((l.inside[0] - l.a[0]) * dx + (l.inside[1] - l.a[1]) * dy) / long;
  const foot = [l.a[0] + dx * f, l.a[1] + dy * f];
  const clip = (v: number) => Math.min(1, Math.max(0, v));
  return { ...l, inside: [clip(2 * foot[0] - l.inside[0]), clip(2 * foot[1] - l.inside[1])] };
};

/** Two knobs on a still picture. Whoever crosses the line from one side to the other went in or out. */
function LineSheet({ c, onClose, onSave }: { c: CameraPage; onClose: () => void; onSave: (l: DoorLine) => Promise<unknown> }) {
  const [line, setLine] = useState<DoorLine>(c.gate_line ?? { a: [0.5, 0], b: [0.5, 1], inside: [0.85, 0.5] });
  const [picture, setPicture] = useState(() => `/api/camera/${c.id}/picture?${Date.now()}`);
  const [hold, setHold] = useState<"a" | "b" | null>(null);
  const pad = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const r = pad.current?.getBoundingClientRect();
    if (!hold || !r) return;
    const at: [number, number] = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
    setLine((l) => {
      const next = { ...l, [hold]: at };
      // "Inside" stays on the side it was on.
      const side = (p: DoorLine) => Math.sign((p.b[0] - p.a[0]) * (p.inside[1] - p.a[1]) - (p.b[1] - p.a[1]) * (p.inside[0] - p.a[0]));
      return side(next) === side(l) || !side(next) ? next : turned(next);
    });
  };
  return (
    <Sheet title="Where is the door line?" onClose={onClose} wide>
      <p className="soft">Pull the two round ends so that everybody who goes in or out must cross the line. Best is a line on the floor of the doorway.</p>
      <div ref={pad} className="line-pad" onPointerMove={move} onPointerUp={() => setHold(null)} onPointerCancel={() => setHold(null)}>
        <img src={picture} alt="" draggable={false} />
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
          <polygon points={half(line)} fill="rgb(55 207 148 / 0.2)" />
          <line className="gate-line" x1={line.a[0] * 1000} y1={line.a[1] * 1000} x2={line.b[0] * 1000} y2={line.b[1] * 1000} />
        </svg>
        {(["a", "b"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-label="End of the line"
            className="knob"
            style={{ left: `${line[k][0] * 100}%`, top: `${line[k][1] * 100}%` }}
            onPointerDown={(e) => {
              setHold(k);
              pad.current?.setPointerCapture(e.pointerId);
            }}
          />
        ))}
      </div>
      <p className="small soft">The green side is inside the godown.</p>
      <div className="row wrap">
        <B look="go" icon={Check} run={() => onSave(line).then(onClose)} done="Saved">
          Save
        </B>
        <B icon={ArrowLeftRight} run={() => setLine(turned(line))}>
          The other side is inside
        </B>
        <B look="quiet" icon={RefreshCw} run={() => setPicture(`/api/camera/${c.id}/picture?${Date.now()}`)}>
          New picture
        </B>
      </div>
    </Sheet>
  );
}

/** The part of the picture on the inner side of the line. */
function half(l: DoorLine): string {
  const side = (x: number, y: number) => (l.b[0] - l.a[0]) * (y - l.a[1]) - (l.b[1] - l.a[1]) * (x - l.a[0]);
  const want = Math.sign(side(l.inside[0], l.inside[1])) || 1;
  const box = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const out: string[] = [];
  for (let i = 0; i < 4; i++) {
    const [p, q] = [box[i], box[(i + 1) % 4]];
    const [sp, sq] = [side(p[0], p[1]) * want, side(q[0], q[1]) * want];
    if (sp >= 0) out.push(`${p[0] * 1000},${p[1] * 1000}`);
    if (sp >= 0 !== sq >= 0) {
      const f = sp / (sp - sq);
      out.push(`${(p[0] + (q[0] - p[0]) * f) * 1000},${(p[1] + (q[1] - p[1]) * f) * 1000}`);
    }
  }
  return out.join(" ");
}
