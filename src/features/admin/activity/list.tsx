import {
  Banknote,
  Boxes,
  Handshake,
  Headset,
  History,
  type LucideIcon,
  Megaphone,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
  UsersRound,
} from "lucide-react";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { getDescriber } from "../core/describe";
import { hrefWith } from "../core/params";
import { Ago } from "../ui/ago";
import { IconTile, Panel, type TileColour } from "../ui/panel";
import { type Activity, getActivity } from "./data";
import { titleOf } from "./name";
import { UndoButton } from "./undo-button";

const looks: Record<string, { icon: LucideIcon; colour: TileColour }> = {
  people: { icon: UsersRound, colour: "ocean" },
  orders: { icon: ShoppingBag, colour: "green" },
  delivery: { icon: Truck, colour: "amber" },
  catalog: { icon: Boxes, colour: "teal" },
  growth: { icon: Megaphone, colour: "plum" },
  crm: { icon: Handshake, colour: "amber" },
  control: { icon: SlidersHorizontal, colour: "ocean" },
  support: { icon: Headset, colour: "teal" },
  money: { icon: Banknote, colour: "green" },
  team: { icon: ShieldCheck, colour: "brick" },
};

/** What was done, by whom, what it was before; and one tap to take it back. */
export async function ActivityList({ entries }: { entries: Activity[] }) {
  const describe = await getDescriber();
  const { t } = describe;
  return (
    <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
      {entries.map((entry) => {
        const look = looks[entry.desk ?? ""] ?? { icon: History, colour: "green" as const };
        const title = titleOf(t, {
          action: entry.action,
          name: entry.name,
          key: entry.key,
          shop: entry.shop_name,
          org: entry.org_name,
        });
        const words = describe.sentence(entry);
        const how = entry.by_assistant
          ? t("log.byTez")
          : entry.by_schedule
            ? t("log.bySchedule")
            : entry.is_undo
              ? t("log.wasUndo")
              : null;
        return (
          <li key={entry.id} className="flex min-h-16 items-center gap-3 px-4 py-3 lg:px-5">
            <IconTile icon={look.icon} colour={look.colour} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-pretty text-ink">
                <bdi>{title}</bdi>
              </p>
              {words ? <p className="num text-sm break-words text-ink/80">{words}</p> : null}
              <p className="text-sm text-muted">
                <bdi>{entry.actor_name ?? t("log.system")}</bdi>
                {how ? ` · ${how}` : null} · <Ago value={entry.created_at} />
              </p>
            </div>
            {entry.undo === "yes" ? (
              <UndoButton id={entry.id} about={title} />
            ) : entry.undo === "undone" ? (
              <span className="text-sm font-semibold text-muted">{t("log.undone")}</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The last few changes to one thing (or by one desk), at the end of its page. */
export function RecentChanges(props: { desk?: string; entityId?: string; limit?: number }) {
  return (
    <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
      <Recent {...props} />
    </Suspense>
  );
}

async function Recent({
  desk,
  entityId,
  limit = 6,
}: {
  desk?: string;
  entityId?: string;
  limit?: number;
}) {
  const [entries, { t }] = await Promise.all([
    getActivity({ desk, entityId, limit }),
    getDescriber(),
  ]);
  if (entries.length === 0) return null;
  return (
    <Panel
      icon={History}
      colour="teal"
      title={t("log.recent")}
      hint={t("log.recentHint")}
      flush
      action={
        entries.length < limit ? null : (
          <Button asChild variant="ghost" size="sm" className="-me-3">
            <Link href={hrefWith("/admin/activity", {}, { about: entityId, desk })}>
              {t("activity.seeAll")}
            </Link>
          </Button>
        )
      }
      className="print:hidden"
    >
      <ActivityList entries={entries} />
    </Panel>
  );
}
