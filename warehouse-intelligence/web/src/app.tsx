import { BookOpenCheck, Boxes, BrainCircuit, Cctv, CircleHelp, Ellipsis, FileText, LayoutGrid, ListChecks, LogIn, LogOut, type LucideIcon, MessageCircleQuestion, PackageSearch, ScanLine, Search, Settings, ShoppingBag, Users, WifiOff } from "lucide-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { onSignedOut } from "./lib/api.ts";
import { forget, hangUp, listen, refresh, useData, useLine } from "./lib/data.ts";
import { light } from "./lib/look.ts";
import { type Me, MeContext, useMay, useMe } from "./lib/me.tsx";
import { A, go, useRoute } from "./lib/route.tsx";
import { dress, inZone, language, onLanguage, t } from "./lib/say.ts";
import { CaseScreen, CheckScreen } from "./screens/check.tsx";
import { DoorScreen, LanguageButton } from "./screens/door.tsx";
import { MovementScreen } from "./screens/movement.tsx";
import { NowScreen } from "./screens/now.tsx";
import { ReviewScreen } from "./screens/review.tsx";
import { Empty, Sheet, Toasts, Trouble, Wait } from "./ui/bits.tsx";

dress();
light();

export function App() {
  const lang = useSyncExternalStore(onLanguage, language);
  return (
    <>
      <Inside key={lang} />
      <Toasts />
    </>
  );
}

function Inside() {
  const { data: me, error, reload } = useData<Me>("/api/me");
  useEffect(
    () =>
      onSignedOut(() => {
        hangUp();
        refresh("/api/me");
      }),
    [],
  );
  useEffect(() => {
    if (me) listen();
  }, [me]);
  if (me) inZone(me.site.timezone);
  if (!me && error?.status === 401)
    return (
      <DoorScreen
        onIn={() => {
          forget();
          reload();
        }}
      />
    );
  if (!me) return <main className="page slim">{error ? <Trouble error={error} again={reload} /> : <Wait />}</main>;
  return (
    <MeContext value={me}>
      <Frame />
    </MeContext>
  );
}

interface Place {
  to: string;
  name: string;
  icon: LucideIcon;
  count?: number;
  rule?: boolean;
}

function usePlaces(): Place[] {
  const may = useMay();
  const { data } = useData<{ n: number; questions: number }>(may("review.answer") ? "/api/todo" : null);
  const all: (Place | false)[] = [
    { to: "/", name: t("Now", "ابھی"), icon: LayoutGrid },
    may("review.answer") && { to: "/check", name: t("To check", "چیک کریں"), icon: ListChecks, count: data?.n },
    may("review.answer") && { to: "/review", name: t("Yes or no", "ہاں یا نہیں"), icon: CircleHelp, count: data?.questions, rule: true },
    may("stock.view") && { to: "/stock", name: t("Stock", "اسٹاک"), icon: Boxes },
    may("stock.view") && { to: "/in", name: t("Goods in", "مال آیا"), icon: LogIn },
    may("stock.view") && { to: "/out", name: t("Goods out", "مال گیا"), icon: LogOut },
    may("invoice.check") && { to: "/bills", name: t("Bills", "بل"), icon: FileText, rule: true },
    may("evidence.view") && { to: "/search", name: t("Find a moment", "لمحہ ڈھونڈیں"), icon: Search },
    may("evidence.view") && { to: "/cameras", name: t("Cameras", "کیمرے"), icon: Cctv },
    (may("evidence.view") || may("finance.view")) && { to: "/reports", name: t("Reports", "رپورٹیں"), icon: BookOpenCheck, rule: true },
    may("people.manage") && { to: "/people", name: t("People", "لوگ"), icon: Users },
    may("invoice.check") && { to: "/suppliers", name: t("Suppliers", "سپلائر"), icon: ShoppingBag },
    may("evidence.view") && { to: "/learning", name: t("Learning", "سیکھنا"), icon: BrainCircuit },
    { to: "/system", name: t("Settings", "ترتیبات"), icon: Settings },
  ];
  return all.filter((x): x is Place => !!x);
}

const here = (path: string, to: string) => (to === "/" ? path === "/" : path === to || path.startsWith(`${to}/`));

function Frame() {
  const { person, site } = useMe();
  const route = useRoute();
  const may = useMay();
  const places = usePlaces();
  const good = useLine();
  const [sheet, setSheet] = useState<"ask" | "more" | "notices" | null>(null);
  const hands = person.role === "worker" || person.role === "viewer";
  useEffect(() => setSheet(null), [route.path]);
  const first = hands
    ? [
        { to: "/work", name: t("Work", "کام"), icon: ScanLine },
        { to: "/find", name: t("Find", "ڈھونڈیں"), icon: PackageSearch },
        { to: "/stock", name: t("Stock", "اسٹاک"), icon: Boxes },
      ]
    : ["/", "/check", "/stock", "/in"].map((to) => places.find((p) => p.to === to)).filter((x): x is Place => !!x);
  useEffect(() => {
    if (hands && route.path === "/") go("/work", true);
  }, [hands, route.path]);
  return (
    <div className="frame">
      {!good && (
        <div className="banner" role="alert">
          <WifiOff size={20} aria-hidden />
          <span className="grow">{t("No connection to the warehouse computer. You see the last known state.", "گودام کے کمپیوٹر سے رابطہ نہیں۔ آخری معلوم حالت دکھائی جا رہی ہے۔")}</span>
        </div>
      )}
      <nav className="rail" aria-label={t("Menu", "مینو")}>
        <div className="rail-name">
          <b>{site.name}</b>
          <span className="small soft">{person.name}</span>
        </div>
        <button type="button" className="rail-ask" onClick={() => setSheet("ask")}>
          <MessageCircleQuestion size={20} aria-hidden /> {t("Ask", "پوچھیں")}
        </button>
        {(hands ? first : places).map((p) => (
          <RailItem key={p.to} of={p} on={here(route.path, p.to)} />
        ))}
        {!hands && may("receiving.count") && <RailItem of={{ to: "/work", name: t("Worker screen", "ورکر اسکرین"), icon: ScanLine }} on={here(route.path, "/work")} />}
        <span className="rail-end">
          <LanguageButton />
        </span>
      </nav>
      <main>
        <Screen path={route.path} onAsk={() => setSheet("ask")} onNotices={() => setSheet("notices")} />
      </main>
      <nav className="dock" aria-label={t("Menu", "مینو")}>
        {first.map((p) => (
          <A key={p.to} to={p.to} aria-current={here(route.path, p.to) ? "page" : undefined}>
            <p.icon size={23} aria-hidden />
            {p.name}
            {!!(p as Place).count && <span className="count">{(p as Place).count}</span>}
          </A>
        ))}
        <button type="button" onClick={() => setSheet("more")}>
          <Ellipsis size={23} aria-hidden />
          {t("More", "مزید")}
        </button>
      </nav>
      {sheet === "more" && (
        <Sheet title={person.name} onClose={() => setSheet(null)}>
          <div className="more-grid">
            {(hands ? places.filter((p) => p.to === "/system") : places.filter((p) => !first.some((f) => f.to === p.to))).map((p) => (
              <A key={p.to} to={p.to}>
                <p.icon size={24} aria-hidden />
                {p.name}
                {!!p.count && <span className="count">{p.count}</span>}
              </A>
            ))}
            {!hands && (
              <A to="/work">
                <ScanLine size={24} aria-hidden />
                {t("Worker screen", "ورکر اسکرین")}
              </A>
            )}
          </div>
          <LanguageButton small={false} />
        </Sheet>
      )}
    </div>
  );
}

function RailItem({ of: p, on }: { of: Place; on: boolean }) {
  return (
    <>
      <A to={p.to} aria-current={on ? "page" : undefined}>
        <p.icon size={20} aria-hidden />
        {p.name}
        {!!p.count && <span className="count">{p.count}</span>}
      </A>
      {p.rule && <hr />}
    </>
  );
}

function Screen({ path, onAsk, onNotices }: { path: string; onAsk: () => void; onNotices: () => void }): ReactNode {
  const [first, id] = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (!first) return <NowScreen onAsk={onAsk} onNotices={onNotices} />;
  if (first === "check") return id ? <CaseScreen key={id} id={id} /> : <CheckScreen />;
  if (first === "review") return <ReviewScreen />;
  if (first === "movement" && id) return <MovementScreen key={id} id={id} />;
  return (
    <div className="page slim">
      <Empty title={t("This page does not exist", "یہ صفحہ موجود نہیں")}>
        <A to="/" className="b">
          {t("To the first page", "پہلے صفحے پر")}
        </A>
      </Empty>
    </div>
  );
}
