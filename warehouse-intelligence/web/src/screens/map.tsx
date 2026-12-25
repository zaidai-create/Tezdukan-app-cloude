import { Map as MapIcon, MapPin } from "lucide-react";
import { useData } from "../lib/data.ts";
import { useTitle } from "../lib/route.tsx";
import { ago, many, num } from "../lib/say.ts";
import { placeKind } from "../lib/words.ts";
import { Card, Empty, Head, Load } from "../ui/bits.tsx";
import { LiveHall, type Plan } from "../ui/live-hall.tsx";
import type { Now } from "./now.tsx";

/** Where things are. Places need no plan: a name is enough, and the last place a carton was seen at. */
export function MapScreen() {
  useTitle("Godown map");
  const { data: now } = useData<Now>("/api/now");
  return (
    <div className="page">
      <Head title="Godown map" under="What stands where, as far as the records and the cameras know" />
      <Load<Plan> path="/api/map">
        {(p) => (
          <>
            {p.zones.some((z) => z.floor) && <LiveHall feed={now?.feed} />}
            <Card title="Places" flush>
              {p.zones.length ? (
                <ul className="list">
                  {p.zones.map((z) => (
                    <li key={z.id}>
                      <span className="sign">
                        <MapPin size={17} aria-hidden />
                      </span>
                      <span className="grow">
                        <b>{z.name}</b>
                        <br />
                        <span className="small soft">
                          {placeKind(z.kind)}
                          {z.products.length > 0 && ` · ${z.products.slice(0, 3).map((x) => x.product).join(", ")}`}
                          {z.seen && ` · camera sees ${num(z.seen.cartons)}, ${ago(z.seen.at)}`}
                        </span>
                      </span>
                      <b className="n">{many(z.labelled + z.usual, "carton", "cartons")}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No places yet" icon={MapIcon}>
                  <p>None are needed to begin. Without them the system remembers what went through the door.</p>
                </Empty>
              )}
            </Card>
          </>
        )}
      </Load>
    </div>
  );
}
