import { CameraOff, FileText, LogIn, LogOut, Package, Search, Truck, User } from "lucide-react";
import { useEffect, useState } from "react";
import { addressOf } from "../lib/me.tsx";
import { A, go, useRoute, useTitle } from "../lib/route.tsx";
import { date, many, num } from "../lib/say.ts";
import { Card, Empty, Head, In, Load, Note } from "../ui/bits.tsx";
import { type Carried, Feed, type Happening } from "../ui/rows.tsx";

interface Found {
  text: string;
  hits: { type: string; id: string; name: string; pieces?: number; cartons?: number }[];
  span: { text?: string; from: string; to: string } | null;
  found: (Happening | Carried)[];
  cameras: { name: string; status?: string; from_at?: string }[];
}
const SIGN: Record<string, typeof Search> = { product: Package, carton: Package, invoice: FileText, receiving: LogIn, dispatch: LogOut, supplier: Truck, person: User };
const IDEAS = ["today", "yesterday 4 pm to 6 pm", "out", "last Monday", "without a record"];

/** By carton, bill, product, person, day or hour: what was written down and what the cameras saw. */
export function SearchScreen() {
  useTitle("Find a moment");
  const { query } = useRoute();
  const [text, setText] = useState(query.get("q") ?? "");
  const [q, setQ] = useState(text);
  useEffect(() => {
    const later = window.setTimeout(() => {
      setQ(text.trim());
      go(text.trim() ? `/search?q=${encodeURIComponent(text.trim())}` : "/search", true);
    }, 350);
    return () => clearTimeout(later);
  }, [text]);
  return (
    <div className="page">
      <Head title="Find a moment" under="A carton, a bill, a product, a person, a day or an hour" />
      <In value={text} onText={setText} type="search" placeholder="C-000278, soap yesterday evening, bill 4319 …" aria-label="What are you looking for?" autoFocus />
      <div className="ideas">
        {IDEAS.map((x) => (
          <button key={x} type="button" onClick={() => setText(x)}>
            {x}
          </button>
        ))}
      </div>
      {q ? (
        <Load<Found> path={`/api/search?q=${encodeURIComponent(q)}`} keep>
          {(r) => (
            <>
              {r.hits.length > 0 && (
                <div className="card flush list">
                  {r.hits.slice(0, 8).map((h) => {
                    const I = SIGN[h.type] ?? Search;
                    return (
                      <A key={h.type + h.id} to={addressOf(h.type, h.id) ?? "/"}>
                        <span className="sign">
                          <I size={17} aria-hidden />
                        </span>
                        <b className="grow">{h.name}</b>
                        {h.pieces != null && <span className="soft n">{num(h.pieces)} pieces</span>}
                      </A>
                    );
                  })}
                </div>
              )}
              {r.cameras.length > 0 && (
                <Note tone="warn" icon={CameraOff}>
                  Not every camera was watching then: {r.cameras.map((c) => c.name).join(", ")}
                </Note>
              )}
              <Card title={r.found.length ? `${many(r.found.length, "moment", "moments")}${r.span ? ` from ${date(r.span.from)}` : ""}` : undefined} flush>
                {r.found.length ? <Feed of={r.found} days /> : <Empty title="Nothing was found" icon={Search}><p>Try a day, a product or the number of a carton.</p></Empty>}
              </Card>
            </>
          )}
        </Load>
      ) : (
        <Load<(Happening | Carried)[]> path="/api/events">{(rows) => <Card title="The newest records" flush><Feed of={rows} days /></Card>}</Load>
      )}
    </div>
  );
}
