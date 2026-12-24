import { ArrowLeft, Delete, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { post, Refused } from "../lib/api.ts";
import { useData } from "../lib/data.ts";
import { type Lang, language, speak, t } from "../lib/say.ts";
import { roleName } from "../lib/words.ts";
import { B, complain, digits, Field, In, Note, Trouble, Wait } from "../ui/bits.tsx";

interface Door {
  ready: boolean;
  site: string | null;
  language: Lang;
  people: { id: string; name: string; role: string; language: Lang }[];
  demo: Record<string, string> | null;
}

export const LanguageButton = ({ small = true }: { small?: boolean }) => (
  <B small={small} look="quiet" run={() => speak(language() === "ur" ? "en" : "ur")} lang={language() === "ur" ? "en" : "ur"}>
    {language() === "ur" ? "English" : "اردو"}
  </B>
);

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
      <div className="door-card">
        <div className="hazard" aria-hidden />
        <div className="door-head">
          <h1>{door.site ?? t("Your warehouse", "آپ کا گودام")}</h1>
          <LanguageButton />
        </div>
        {!door.ready ? (
          <Setup onIn={onIn} />
        ) : who ? (
          <PinPad who={who} onBack={() => setWho(null)} onIn={onIn} hint={door.demo?.[who.name]} />
        ) : (
          <>
            <p className="door-ask">{t("Who are you?", "آپ کون ہیں؟")}</p>
            <ul className="door-list">
              {door.people.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setWho(p)}>
                    <b className="grow">{p.name}</b>
                    <span className="soft">{roleName(p.role)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {door.demo && <div className="demo-note">{t("Demo. This warehouse, its people and its goods are invented.", "ڈیمو۔ یہ گودام، لوگ اور مال فرضی ہیں۔")}</div>}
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
      speak(who.language);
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
        <ArrowLeft size={18} className="flip" aria-hidden /> {t("Somebody else", "کوئی اور")}
      </button>
      <p className="door-ask">
        {who.name}, {t("your PIN", "آپ کا پن")}
      </p>
      <div className="pin-dots" dir="ltr" role="status" aria-label={t(`${pin.length} digits entered`, `${pin.length} ہندسے درج`)}>
        {pin ? [...pin].map((_, i) => <i key={i} />) : <span className="soft">{hint ? `${t("Demo PIN", "ڈیمو پن")}: ${hint}` : " "}</span>}
      </div>
      <div className="pin-keys" dir="ltr">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button type="button" key={d} onClick={() => setPin(pin.length < 12 ? pin + d : pin)}>
            {d}
          </button>
        ))}
        <button type="button" onClick={() => setPin(pin.slice(0, -1))} aria-label={t("Delete the last digit", "آخری ہندسہ مٹائیں")}>
          <Delete aria-hidden />
        </button>
        <button type="button" onClick={() => setPin(pin.length < 12 ? `${pin}0` : pin)}>
          0
        </button>
        <B look="go" run={enter} disabled={pin.length < 4 || wait > 0}>
          {wait > 0 ? wait : t("Enter", "داخل")}
        </B>
      </div>
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
    </div>
  );
}

function Setup({ onIn }: { onIn: () => void }) {
  const [v, setV] = useState({ code: "", site: "", name: "", phone: "", pin: "", again: "" });
  const put = (k: keyof typeof v) => (s: string) => setV({ ...v, [k]: s });
  const same = v.pin === v.again;
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      <Note icon={KeyRound}>{t("The setup code was printed at the end of the installation.", "سیٹ اپ کوڈ انسٹالیشن کے آخر میں دکھایا گیا تھا۔")}</Note>
      <Field name={t("Setup code", "سیٹ اپ کوڈ")}>
        <In value={v.code} onText={put("code")} dir="ltr" />
      </Field>
      <Field name={t("Name of the warehouse", "گودام کا نام")}>
        <In value={v.site} onText={put("site")} />
      </Field>
      <Field name={t("Your name", "آپ کا نام")}>
        <In value={v.name} onText={put("name")} autoComplete="name" />
      </Field>
      <Field name={t("Your WhatsApp number", "آپ کا واٹس ایپ نمبر")} hint={t("Not needed now. With it the system recognises your messages.", "ابھی ضروری نہیں۔ اس سے سسٹم آپ کے پیغام پہچانے گا۔")}>
        <In value={v.phone} onText={put("phone")} inputMode="tel" dir="ltr" placeholder="0300 1234567" />
      </Field>
      <div className="fields">
        <Field name={t("Choose a PIN", "پن چنیں")} hint={t("At least 6 digits", "کم از کم 6 ہندسے")}>
          <In value={v.pin} onText={(s) => put("pin")(digits(s))} type="password" inputMode="numeric" dir="ltr" autoComplete="new-password" />
        </Field>
        <Field name={t("The same PIN again", "وہی پن دوبارہ")} wrong={v.again && !same ? t("The two are not the same", "دونوں ایک جیسے نہیں") : undefined}>
          <In value={v.again} onText={(s) => put("again")(digits(s))} type="password" inputMode="numeric" dir="ltr" autoComplete="new-password" />
        </Field>
      </div>
      <B
        look="go"
        type="submit"
        disabled={!v.site.trim() || !v.name.trim() || v.pin.length < 6 || !same}
        run={async () => {
          await post("/api/setup", { code: v.code, site: v.site, name: v.name, pin: v.pin, phone: v.phone || null, language: language() });
          onIn();
        }}
      >
        {t("Open the warehouse", "گودام شروع کریں")}
      </B>
    </form>
  );
}
