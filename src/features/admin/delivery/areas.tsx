import { MapPinned, Pencil, Plus } from "lucide-react";
import type { getTranslations } from "next-intl/server";
import { formatNumber } from "@/lib/format";
import { formatRs, paisaToRupees } from "@/lib/money";
import type { AdminArea } from "../core/areas";
import type { FieldGroup, Option } from "../core/fields";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import { Panel } from "../ui/panel";
import { inherited, type Terms } from "./fees";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

const columns = "lg:grid-cols-[minmax(0,1.7fr)_72px_repeat(4,minmax(0,1fr))_64px_44px] lg:gap-x-4";

/** Rupees as they are typed, for the grey hint inside an empty box. */
const typed = (paisa: number | null) => (paisa === null ? undefined : String(paisaToRupees(paisa)));

function groupsFor(t: T, area: AdminArea | null, cities: Option[], from: Terms): FieldGroup[] {
  const f = (name: string) => t(`fields.${name}` as "fields.name");
  const isCity = area?.kind === "city";
  return [
    {
      title: t("areas.termsTitle"),
      hint: isCity ? t("areas.termsHintCity") : t("areas.termsHint"),
      fields: [
        {
          kind: "rupees",
          name: "delivery_fee_paisa",
          label: f("delivery_fee_paisa"),
          placeholder: typed(from.fee),
          half: true,
        },
        {
          kind: "rupees",
          name: "free_delivery_above_paisa",
          label: f("free_delivery_above_paisa"),
          placeholder: typed(from.freeAbove),
          half: true,
        },
        {
          kind: "rupees",
          name: "min_order_paisa",
          label: f("min_order_paisa"),
          placeholder: typed(from.minOrder),
          half: true,
        },
        {
          kind: "number",
          name: "eta_minutes",
          label: f("eta_minutes"),
          placeholder: from.eta === null ? undefined : String(from.eta),
          suffix: t("units.minutes"),
          min: 5,
          max: 240,
          half: true,
        },
      ],
    },
    {
      title: t("areas.placeTitle"),
      fields: [
        { kind: "text", name: "name", label: f("name"), max: 80, required: true, half: true },
        { kind: "text", name: "name_ur", label: f("name_ur"), max: 80, dir: "rtl", half: true },
        ...(isCity
          ? []
          : [
              {
                kind: "pick" as const,
                name: "parent_id",
                label: t("areas.city"),
                options: cities,
                required: area !== null,
                none: area === null ? t("areas.isCity") : undefined,
              },
            ]),
        {
          kind: "number",
          name: "radius_m",
          label: f("radius_m"),
          suffix: t("units.km"),
          scale: 1000,
          decimals: 1,
          min: 0.1,
          max: 100,
          half: true,
        },
        {
          kind: "number",
          name: "sort_order",
          label: f("sort_order"),
          min: 0,
          max: 9999,
          half: true,
        },
        {
          kind: "spot",
          name: "center_lat",
          lng: "center_lng",
          radius: "radius_m",
          label: t("areas.centre"),
        },
        {
          kind: "text",
          name: "pause_reason",
          label: f("pause_reason"),
          hint: t("areas.pauseHint"),
          max: 200,
        },
        {
          kind: "switch",
          name: "is_active",
          label: t("areas.active"),
          hint: t("areas.activeHint"),
        },
      ],
    },
  ];
}

/** Cities and the areas inside them: what applies where, and a switch to stop delivery there. */
export function AreasPanel({
  t,
  areas,
  defaults,
  platformDecides,
  openId,
}: {
  t: T;
  areas: AdminArea[];
  defaults: Terms;
  platformDecides: boolean;
  /** Came from the search or a link: this area's form opens by itself. */
  openId: string | null;
}) {
  const cities = areas.filter((area) => area.kind === "city");
  const cityOptions: Option[] = cities.map((city) => ({ value: city.id, label: city.name }));
  const ordered = cities.flatMap((city) => [
    city,
    ...areas.filter((area) => area.parent_id === city.id),
  ]);
  const money = (own: number | null, from: number | null, free = false) => {
    const value = own ?? from;
    const text = value === null ? "–" : free && value === 0 ? t("areas.never") : formatRs(value);
    // Grey: not set here, comes from above.
    return <span className={own === null ? "text-muted" : "font-semibold text-ink"}>{text}</span>;
  };

  return (
    <Panel
      id="areas"
      icon={MapPinned}
      colour="ocean"
      title={t("areas.title")}
      hint={platformDecides ? t("areas.hint") : t("areas.hintDukan")}
      flush
      action={
        <EditSheet
          entity="area"
          id={null}
          title={t("areas.add")}
          groups={groupsFor(t, null, cityOptions, defaults)}
          values={{ parent_id: cities[0]?.id, is_active: true, sort_order: areas.length }}
        >
          <Plus aria-hidden strokeWidth={1.75} />
          {t("areas.add")}
        </EditSheet>
      }
    >
      {ordered.length === 0 ? (
        <NothingHere icon={MapPinned} title={t("areas.empty")} hint={t("areas.emptyHint")} />
      ) : (
        <div className="[&>div]:rounded-none [&>div]:border-0 [&>div]:bg-transparent [&>div]:shadow-none">
          <ListPanel
            label={t("areas.title")}
            columns={columns}
            titles={[
              { label: t("areas.name") },
              { label: t("areas.dukans"), end: true },
              { label: t("fields.delivery_fee_paisa"), end: true },
              { label: t("areas.freeAbove"), end: true },
              { label: t("fields.min_order_paisa"), end: true },
              { label: t("areas.eta"), end: true },
              { label: t("areas.open"), end: true },
              { label: "" },
            ]}
          >
            {ordered.map((area) => {
              const city = cities.find((item) => item.id === area.parent_id);
              const { terms, from } = inherited(area, city, defaults);
              return (
                <PlainRow key={area.id} columns={columns}>
                  <div className={area.kind === "zone" ? "min-w-0 ps-4" : "min-w-0"}>
                    <p className="truncate text-base font-semibold text-ink">
                      <bdi>{area.name}</bdi>
                    </p>
                    {area.name_ur ? (
                      <p className="hidden truncate text-sm text-muted lg:block">
                        <bdi lang="ur">{area.name_ur}</bdi>
                      </p>
                    ) : null}
                    <p className="num text-sm text-muted lg:hidden">
                      {[
                        formatRs(terms.fee ?? 0),
                        terms.freeAbove
                          ? t("areas.freeFrom", { amount: formatRs(terms.freeAbove) })
                          : null,
                        t("describe.minutes", { value: terms.eta ?? 45 }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {area.delivery_paused || !area.is_active ? (
                      <p className="text-sm font-semibold text-danger-ink">
                        {area.is_active
                          ? area.pause_reason
                            ? t("areas.pausedWhy", { reason: area.pause_reason })
                            : t("areas.paused")
                          : t("areas.hidden")}
                      </p>
                    ) : null}
                  </div>
                  <span className="num hidden text-end text-muted lg:block">
                    {formatNumber(area.dukans)}
                  </span>
                  <span className="num hidden text-end lg:block">
                    {money(area.delivery_fee_paisa, from.fee)}
                  </span>
                  <span className="num hidden text-end lg:block">
                    {money(area.free_delivery_above_paisa, from.freeAbove, true)}
                  </span>
                  <span className="num hidden text-end lg:block">
                    {money(area.min_order_paisa, from.minOrder)}
                  </span>
                  <span className="num hidden text-end lg:block">
                    <span
                      className={
                        area.eta_minutes === null ? "text-muted" : "font-semibold text-ink"
                      }
                    >
                      {t("describe.minutes", { value: terms.eta ?? 45 })}
                    </span>
                  </span>
                  <div className="flex items-center justify-end gap-1 lg:contents">
                    <span className="flex justify-end">
                      <LiveSwitch
                        label={t("areas.openLabel", { name: area.name })}
                        checked={!area.delivery_paused}
                        kind="entity"
                        target={{ entity: "area", id: area.id }}
                        field="delivery_paused"
                        inverted
                      />
                    </span>
                    <EditSheet
                      entity="area"
                      id={area.id}
                      title={area.name}
                      hint={
                        area.kind === "city"
                          ? t("areas.cityHint", { count: area.dukans })
                          : t("areas.zoneHint", { city: city?.name ?? "", count: area.dukans })
                      }
                      groups={groupsFor(t, area, cityOptions, from)}
                      values={area}
                      defaultOpen={area.id === openId}
                      variant="ghost"
                      size="icon"
                      className="justify-self-end"
                    >
                      <Pencil aria-hidden strokeWidth={1.75} />
                      <span className="sr-only">{t("areas.edit", { name: area.name })}</span>
                    </EditSheet>
                  </div>
                </PlainRow>
              );
            })}
          </ListPanel>
        </div>
      )}
    </Panel>
  );
}
