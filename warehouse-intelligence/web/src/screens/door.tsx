import { ArrowLeft, Boxes, Delete, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { post, Refused } from "../lib/api.ts";
import { useData } from "../lib/data.ts";
import { roleName } from "../lib/words.ts";
import { B, complain, digits, Field, In, Note, Trouble, Wait } from "../ui/bits.tsx";

interface Door {
  ready: boolean;
  site: string | null;
  people: { id: string; name: string; role: string }[];
  demo: Record<string, string> | null;
  /** The first visit must type the setup code: this page was not opened on the godown's own computer. */
  code: boolean;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

export function DoorScreen({ onIn }: { onIn: () => void }) {
  const { data: door, error, reload } = useData<Door>("/api/door");
  const [who, setWho] = useState<Door["people"][number] | null>(null);
  if (!door)
    return (
      <main className="door">
        <div className="door-card">{error ? <Trouble error={error} again={reload} /> : <Wait />}</div>
      </main>
    );
  return (
    <main className="door">
      <div className={`door-card${door.ready ? "" : " setup"}`}>
        <div className="door-head">
          <span className="mark">
            <Boxes size={24} aria-hidden />
          </span>
          <div>
            <h1>{door.site ?? "Your godown"}</h1>
            <p className="soft small">{door.ready ? "Sign in to see what is going on" : "Two minutes, and it can see"}</p>
          </div>
        </div>
        {!door.ready ? (
          <Setup onIn={onIn} code={door.code} />
        ) : who ? (
          <PinPad who={who} onBack={() => setWho(null)} onIn={onIn} hint={door.demo?.[who.name]} />
        ) : (
          <>
            <p className="door-ask">Who are you?</p>
            <ul className="door-list">
              {door.people.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setWho(p)}>
                    <span className="face pale-face">{initials(p.name)}</span>
                    <b className="grow">{p.name}</b>
                    <span className="soft small">{roleName(p.role)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {door.demo && <div className="demo-note">Demo. This godown, its people and its goods are invented.</div>}
      </div>
    </main>
  );
}

function PinPad({ who, onBack, onIn, hint }: { who: Door["people"][number]; onBack: () => void; onIn: () => void; hint?: string }) {
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState("");
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const clock = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(clock);
  }, [wait]);
  const enter = async () => {
    if (pin.length < 4 || wait > 0) return;
    try {
      await post("/api/sign-in", { person: who.id, pin });
      onIn();
    } catch (e) {
      setPin("");
      if (e instanceof Refused) {
        setWrong(e.message);
        if (typeof e.detail.wait === "number") setWait(Math.ceil(e.detail.wait));
      } else complain(e);
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const d = digits(e.key);
      if (/^\d$/.test(d)) setPin((p) => (p.length < 12 ? p + d : p));
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
      else if (e.key === "Enter") void enter();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className="pin">
      <button type="button" className="back" onClick={onBack}>
        <ArrowLeft size={18} aria-hidden /> Somebody else
      </button>
      <p className="door-ask">{who.name}, your PIN</p>
      <div className="pin-dots" role="status" aria-label={`${pin.length} digits entered`}>
        {pin ? [...pin].map((_, i) => <i key={i} />) : <span className="soft">{hint ? `Demo PIN: ${hint}` : " "}</span>}
      </div>
      <div className="pin-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button type="button" key={d} onClick={() => setPin(pin.length < 12 ? pin + d : pin)}>
            {d}
          </button>
        ))}
        <button type="button" onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete the last digit">
          <Delete aria-hidden />
        </button>
        <button type="button" onClick={() => setPin(pin.length < 12 ? `${pin}0` : pin)}>
          0
        </button>
        <B look="go" run={enter} disabled={pin.length < 4 || wait > 0}>
          {wait > 0 ? wait : "Enter"}
        </B>
      </div>
      {wrong && (
        <p className="wrong" role="alert">
          {wrong}
        </p>
      )}
    </div>
  );
}

function Setup({ onIn, code }: { onIn: () => void; code: boolean }) {
  const [v, setV] = useState({ code: "", site: "", name: "", phone: "", pin: "", again: "" });
  const put = (k: keyof typeof v) => (s: string) => setV({ ...v, [k]: s });
  const same = v.pin === v.again;
  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      {code && (
        <>
          <Note icon={KeyRound}>The setup code was printed at the end of the installation.</Note>
          <Field name="Setup code">
            <In value={v.code} onText={put("code")} />
          </Field>
        </>
      )}
      <Field name="Name of the godown">
        <In value={v.site} onText={put("site")} placeholder="Madina Traders, basement" autoFocus />
      </Field>
      <Field name="Your name">
        <In value={v.name} onText={put("name")} autoComplete="name" />
      </Field>
      {code && (
        <Field name="Your WhatsApp number" hint="Not needed now. With it the system recognises your messages.">
          <In value={v.phone} onText={put("phone")} inputMode="tel" placeholder="0300 1234567" />
        </Field>
      )}
      <div className="fields">
        <Field name="Choose a PIN" hint="At least 6 digits, not 123456">
          <In value={v.pin} onText={(s) => put("pin")(digits(s))} type="password" inputMode="numeric" autoComplete="new-password" />
        </Field>
        <Field name="The same PIN again" wrong={v.again && !same ? "The two are not the same" : undefined}>
          <In value={v.again} onText={(s) => put("again")(digits(s))} type="password" inputMode="numeric" autoComplete="new-password" />
        </Field>
      </div>
      <B
        look="go"
        type="submit"
        disabled={!v.site.trim() || !v.name.trim() || v.pin.length < 6 || !same}
        run={async () => {
          await post("/api/setup", { code: v.code, site: v.site, name: v.name, pin: v.pin, phone: v.phone || null, language: "en" });
          onIn();
        }}
      >
        Open the godown
      </B>
    </form>
  );
}
