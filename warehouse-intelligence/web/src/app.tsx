import { Bell, BookOpenCheck, Boxes, BrainCircuit, Cctv, CircleAlert, CircleHelp, ClipboardCheck, Ellipsis, FileText, ListChecks, LogIn, LogOut, type LucideIcon, Map as MapIcon, MessageCircleQuestion, Moon, Radio, RefreshCw, ScanLine, Search, Settings, Sun, Truck, Users, WifiOff } from "lucide-react";
import { Component, type ReactNode, useEffect, useState } from "react";
import { onSignedOut, post } from "./lib/api.ts";
import { forget, hangUp, listen, refresh, useData, useLine } from "./lib/data.ts";
import { ownPass, startEye, stopEye, useEye } from "./lib/eye.ts";
import { light, setMode } from "./lib/look.ts";
import { type Me, MeContext, useMay, useMe } from "./lib/me.tsx";
import { A, useRoute } from "./lib/route.tsx";
import { inZone } from "./lib/say.ts";
import { AskSheet, NoticeSheet } from "./screens/ask.tsx";
import { BillScreen, BillsScreen } from "./screens/bills.tsx";
import { CamScreen } from "./screens/cam.tsx";
import { CameraScreen, CamerasScreen, ConnectScreen } from "./screens/cameras.tsx";
import { CaseScreen, CheckScreen } from "./screens/check.tsx";
import { DoorScreen, initials } from "./screens/door.tsx";
import { CartonScreen, InScreen, InsScreen, OutScreen, OutsScreen, ProductScreen, StockScreen } from "./screens/goods.tsx";
import { LearningScreen } from "./screens/learning.tsx";
import { MapScreen } from "./screens/map.tsx";
import { MovementScreen } from "./screens/movement.tsx";
import { NowScreen } from "./screens/now.tsx";
import { DayScreen, PeopleScreen, PersonScreen, SupplierScreen, SuppliersScreen, SystemScreen } from "./screens/office.tsx";
import { ReviewScreen } from "./screens/review.tsx";
import { CountScreen, ScanScreen } from "./screens/scan.tsx";
import { SearchScreen } from "./screens/search.tsx";
import { B, Empty, Sheet, Toasts, Trouble, Wait } from "./ui/bits.tsx";

light();

export function App() {
  const { path, hash } = useRoute();
  return (
    <>
      {path === "/cam" ? <CamScreen hash={hash} /> : <Inside />}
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

/** A fault on one screen must never take the menu away with it. */
class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="page slim">
        <Empty title="This screen has a fault" icon={CircleAlert}>
          <p>Your records are safe. Try again, or go on with another screen.</p>
          <B icon={RefreshCw} small run={() => this.setState({ broken: false })}>
            Try again
          </B>
        </Empty>
      </div>
    );
  }
}

interface Place {
  to: string;
  name: string;
  icon: LucideIcon;
  count?: number;
}

function usePlaces(): { title: string; of: Place[] }[] {
  const may = useMay();
  const { data } = useData<{ n: number; questions: number }>(may("review.answer") ? "/api/todo" : null);
  const { data: counts } = useData<{ state: string }[]>(may("stock.count") ? "/api/counts" : null);
  const only = (of: (Place | false)[]) => of.filter((x): x is Place => !!x);
  return [
    {
      title: "",
      of: only([
        may("evidence.view") ? { to: "/", name: "Live", icon: Radio } : { to: "/", name: "Today", icon: Sun },
        may("review.answer") && { to: "/check", name: "To check", icon: ListChecks, count: data?.n },
        may("review.answer") && { to: "/review", name: "Yes or no", icon: CircleHelp, count: data?.questions },
      ]),
    },
    {
      title: "Goods",
      of: only([
        may("carton.move") && { to: "/scan", name: "Scan", icon: ScanLine },
        may("stock.view") && { to: "/stock", name: "Stock", icon: Boxes },
        may("stock.view") && { to: "/in", name: "Goods in", icon: LogIn },
        may("stock.view") && { to: "/out", name: "Goods out", icon: LogOut },
        may("stock.count") && { to: "/count", name: "Count", icon: ClipboardCheck, count: counts?.filter((c) => c.state === "asked").length },
        may("invoice.check") && { to: "/bills", name: "Bills", icon: FileText },
        may("invoice.check") && { to: "/suppliers", name: "Suppliers", icon: Truck },
      ]),
    },
    {
      title: "Eyes",
      of: only([
        may("evidence.view") && { to: "/search", name: "Find a moment", icon: Search },
        may("evidence.view") && { to: "/cameras", name: "Cameras", icon: Cctv },
        may("stock.view") && { to: "/map", name: "Godown map", icon: MapIcon },
        may("evidence.view") && { to: "/learning", name: "Learning", icon: BrainCircuit },
      ]),
    },
    {
      title: "Office",
      of: only([
        (may("evidence.view") || may("finance.view")) && { to: "/reports", name: "Reports", icon: BookOpenCheck },
        may("people.manage") && { to: "/people", name: "People", icon: Users },
        { to: "/system", name: "Settings", icon: Settings },
      ]),
    },
  ].filter((g) => g.of.length);
}

const here = (path: string, to: string) => (to === "/" ? path === "/" : path === to || path.startsWith(`${to}/`));

function Frame() {
  const { person, site, demo } = useMe();
  const route = useRoute();
  const may = useMay();
  const groups = usePlaces();
  const good = useLine();
  const eye = useEye();
  const [sheet, setSheet] = useState<"ask" | "more" | "notices" | "me" | null>(null);
  const [night, setNight] = useState(document.documentElement.dataset.mode === "dark");
  const { data: notices } = useData<{ read_at: string | null }[]>("/api/notices");
  const unread = notices?.filter((n) => !n.read_at).length ?? 0;
  const places = groups.flatMap((g) => g.of);
  const asks = may("evidence.view");
  useEffect(() => setSheet(null), [route.path]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSheet("ask");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    // This computer was the camera when it was last closed: it is again.
    const pass = ownPass();
    if (pass && may("camera.manage")) void startEye(pass);
    return stopEye;
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The owner asks, the people in the hall scan: that is the large button in the middle.
  const first = (asks ? ["/", "/check", "/stock"] : ["/", "/count", "/stock"]).map((to) => places.find((p) => p.to === to)).filter((x): x is Place => !!x);
  const turn = () => {
    setMode(night ? "light" : "dark");
    setNight(!night);
  };
  return (
    <div className="frame">
      {!good && (
        <div className="banner" role="alert">
          <WifiOff size={20} aria-hidden />
          <span className="grow">No connection to the godown's computer. You see the last known state.</span>
        </div>
      )}
      <nav className="side" aria-label="Menu">
        <A to="/" className="side-name">
          <Mark />
          <span className="grow">
            <b>{site.name}</b>
          </span>
        </A>
        {groups.map((g) => (
          <div key={g.title}>
            {g.title && <h4>{g.title}</h4>}
            {g.of.map((p) => (
              <A key={p.to} to={p.to} aria-current={here(route.path, p.to) ? "page" : undefined}>
                <p.icon size={19} aria-hidden />
                {p.name}
                {!!p.count && <span className="count">{p.count}</span>}
              </A>
            ))}
          </div>
        ))}
        {demo && (
          <div className="side-end">
            <div className="demo-note">Demo: everything here is invented</div>
          </div>
        )}
      </nav>
      <div>
        <header className="bar">
          <span className="narrow-only">
            <Mark />
          </span>
          <div className="bar-name narrow-only grow">
            <b className="cut">{site.name}</b>
            <span className="small soft">{demo ? "Demo, all invented" : good ? "Connected" : "No connection"}</span>
          </div>
          {asks && (
            <button type="button" className="seek wide-only" onClick={() => setSheet("ask")}>
              <MessageCircleQuestion size={18} aria-hidden /> Ask your godown anything
              <kbd>Ctrl K</kbd>
            </button>
          )}
          <span className="grow wide-only" />
          {eye.state === "on" && (
            <A to="/cameras" className="live-dot wide-only">
              <i aria-hidden /> This computer is a camera
            </A>
          )}
          <button type="button" className="round wide-only" onClick={turn} aria-label={night ? "Day colours" : "Night colours"}>
            {night ? <Sun size={19} aria-hidden /> : <Moon size={19} aria-hidden />}
          </button>
          <button type="button" className="round" onClick={() => setSheet("notices")} aria-label={unread ? `${unread} new messages` : "Messages"}>
            <Bell size={19} aria-hidden />
            {unread > 0 && <span className="count">{unread}</span>}
          </button>
          <button type="button" className="face" onClick={() => setSheet("me")} aria-label={person.name}>
            {initials(person.name)}
          </button>
        </header>
        <main>
          <Safe key={route.path}>
            <Screen path={route.path} />
          </Safe>
        </main>
      </div>
      <nav className="dock" aria-label="Menu">
        {first.slice(0, 2).map((p) => (
          <DockItem key={p.to} of={p} on={here(route.path, p.to)} />
        ))}
        {asks && (
          <button type="button" className="dock-ask" onClick={() => setSheet("ask")}>
            <MessageCircleQuestion size={22} aria-hidden />
            Ask
          </button>
        )}
        {!asks && may("carton.move") && (
          <A to="/scan" className="dock-ask">
            <ScanLine size={22} aria-hidden />
            Scan
          </A>
        )}
        {first.slice(2).map((p) => (
          <DockItem key={p.to} of={p} on={here(route.path, p.to)} />
        ))}
        <button type="button" onClick={() => setSheet("more")}>
          <Ellipsis size={22} aria-hidden />
          More
        </button>
      </nav>
      {sheet === "ask" && <AskSheet onClose={() => setSheet(null)} />}
      {sheet === "notices" && <NoticeSheet onClose={() => setSheet(null)} />}
      {sheet === "more" && (
        <Sheet title="Everything" onClose={() => setSheet(null)}>
          <div className="more-grid">
            {places
              .filter((p) => !first.some((f) => f.to === p.to) && (asks || p.to !== "/scan"))
              .map((p) => (
                <A key={p.to} to={p.to}>
                  <p.icon size={23} aria-hidden />
                  {p.name}
                  {!!p.count && <span className="count">{p.count}</span>}
                </A>
              ))}
          </div>
        </Sheet>
      )}
      {sheet === "me" && (
        <Sheet title={person.name} onClose={() => setSheet(null)}>
          <p className="soft">Signed in on this device at {site.name}.</p>
          <div className="row wrap">
            <B icon={night ? Sun : Moon} run={turn}>
              {night ? "Day colours" : "Night colours"}
            </B>
            <B
              icon={LogOut}
              run={async () => {
                stopEye();
                await post("/api/sign-out");
                hangUp();
                forget();
                refresh("/api/me");
                location.reload();
              }}
            >
              Sign out
            </B>
          </div>
        </Sheet>
      )}
    </div>
  );
}

const Mark = () => (
  <span className="mark" aria-hidden>
    <Boxes size={20} />
  </span>
);

const DockItem = ({ of: p, on }: { of: Place; on: boolean }) => (
  <A to={p.to} aria-current={on ? "page" : undefined}>
    <p.icon size={22} aria-hidden />
    {p.name}
    {!!p.count && <span className="count">{p.count}</span>}
  </A>
);

function Screen({ path }: { path: string }): ReactNode {
  const [first, id] = path.split("/").filter(Boolean).map(decodeURIComponent);
  switch (first) {
    case undefined:
      return <NowScreen />;
    case "check":
      return id ? <CaseScreen key={id} id={id} /> : <CheckScreen />;
    case "review":
      return <ReviewScreen />;
    case "movement":
      if (id) return <MovementScreen key={id} id={id} />;
      break;
    case "cameras":
      return id === "new" ? <ConnectScreen /> : id ? <CameraScreen key={id} id={id} /> : <CamerasScreen />;
    case "stock":
      return id ? <ProductScreen key={id} id={id} /> : <StockScreen />;
    case "carton":
      if (id) return <CartonScreen key={id} id={id} />;
      break;
    case "in":
      return id ? <InScreen key={id} id={id} /> : <InsScreen />;
    case "out":
      return id ? <OutScreen key={id} id={id} /> : <OutsScreen />;
    case "bills":
      return id ? <BillScreen key={id} id={id} /> : <BillsScreen />;
    case "suppliers":
      return id ? <SupplierScreen key={id} id={id} /> : <SuppliersScreen />;
    case "scan":
    case "work":
    case "find":
      return <ScanScreen />;
    case "count":
      return <CountScreen />;
    case "search":
      return <SearchScreen />;
    case "map":
      return <MapScreen />;
    case "learning":
      return <LearningScreen />;
    case "reports":
      return <DayScreen key={id} day={id && /^\d{4}-\d\d-\d\d$/.test(id) ? id : undefined} />;
    case "people":
      return id ? <PersonScreen key={id} id={id} /> : <PeopleScreen />;
    case "system":
      return <SystemScreen />;
  }
  return (
    <div className="page slim">
      <Empty title="This page does not exist">
        <A to="/" className="b">
          To the live picture
        </A>
      </Empty>
    </div>
  );
}
