import { Star } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { storageUrl } from "@/features/ordering/images";
import { ActionButton } from "../ui/action-button";
import { NothingHere } from "../ui/list";
import { Panel } from "../ui/panel";
import { AddFeatured } from "./add-featured";
import { dukanOptions, type Promotions } from "./data";
import type { T } from "./fields";

export function PickFeatured({ promotions }: { promotions: Promotions }) {
  const chosen = new Set(promotions.featured.map((dukan) => dukan.id));
  return (
    <AddFeatured options={dukanOptions(promotions).filter((option) => !chosen.has(option.value))} />
  );
}

/** Dukans customers see before all others. */
export function FeaturedTab({ t, promotions }: { t: T; promotions: Promotions }) {
  const { featured } = promotions;
  if (featured.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere
          icon={Star}
          title={t("promotions.noFeatured")}
          hint={t("promotions.featuredHint")}
          action={<PickFeatured promotions={promotions} />}
        />
      </div>
    );
  }
  return (
    <Panel
      icon={Star}
      colour="amber"
      title={t("promotions.tabs.featured")}
      hint={t("promotions.featuredHint")}
      flush
    >
      <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
        {featured.map((dukan) => (
          <li key={dukan.id} className="flex min-h-16 items-center gap-3 px-4 py-3 lg:px-5">
            <Avatar className="size-12">
              {dukan.photo_path ? (
                <AvatarImage src={storageUrl(dukan.photo_path, "shop-media") ?? undefined} alt="" />
              ) : null}
              <AvatarFallback name={dukan.name} />
            </Avatar>
            <span className="min-w-0 flex-1">
              <span
                dir="auto"
                className="block truncate match-parent text-base font-semibold text-ink"
              >
                {dukan.name}
              </span>
              {dukan.area ? (
                <span dir="auto" className="block truncate match-parent text-sm text-muted">
                  {dukan.area}
                </span>
              ) : null}
            </span>
            <ActionButton
              variant="ghost"
              change={{
                kind: "entity",
                target: { entity: "featured", id: dukan.id },
                patch: { is_featured: false },
              }}
            >
              {t("promotions.unfeature")}
              <span className="sr-only">{dukan.name}</span>
            </ActionButton>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
