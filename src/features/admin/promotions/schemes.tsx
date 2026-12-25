import { Boxes, Pencil } from "lucide-react";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, PlainRow } from "../ui/list";
import { LiveSwitch } from "../ui/live-switch";
import type { AdminScheme } from "./data";
import { schemeFields, type T } from "./fields";
import { Period, StateTag } from "./state-tag";

const columns =
  "gap-x-3 grid-cols-[minmax(0,1fr)_auto] lg:gap-x-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_112px]";

/** Wholesale offers the distributors made. The team can stop one or say when it ends. */
export function SchemesTab({ t, schemes }: { t: T; schemes: AdminScheme[] }) {
  if (schemes.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere
          icon={Boxes}
          title={t("promotions.noSchemes")}
          hint={t("promotions.noSchemesHint")}
        />
      </div>
    );
  }
  const groups = schemeFields(t);
  return (
    <>
      <p className="px-1 text-base text-muted">{t("promotions.schemesHint")}</p>
      <ListPanel
        label={t("promotions.tabs.schemes")}
        columns={columns}
        titles={[
          { label: t("promotions.scheme") },
          { label: t("list.distributor") },
          { label: t("fields.kind") },
          { label: t("fields.status") },
          { label: "" },
        ]}
      >
        {schemes.map((scheme) => (
          <PlainRow key={scheme.id} columns={columns}>
            <div className="min-w-0">
              <p dir="auto" className="truncate match-parent text-base font-semibold text-ink">
                {scheme.name}
              </p>
              {scheme.description ? (
                <p className="text-sm text-pretty text-muted">
                  <bdi>{scheme.description}</bdi>
                </p>
              ) : null}
              <p className="truncate text-sm text-muted lg:hidden">
                <bdi>{scheme.org}</bdi> · {t(`options.kind.${scheme.kind as "bundle"}`)}
              </p>
            </div>
            <span dir="auto" className="hidden truncate match-parent text-base text-ink lg:block">
              {scheme.org}
            </span>
            <span className="hidden text-base text-ink lg:block">
              {t(`options.kind.${scheme.kind as "bundle"}`)}
            </span>
            <span className="order-last col-span-full flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted lg:order-none lg:col-span-1">
              <StateTag t={t} state={scheme.state} />
              <span>
                <Period t={t} row={scheme} />
              </span>
            </span>
            <span className="flex items-center justify-end">
              <EditSheet
                entity="scheme"
                id={scheme.id}
                title={scheme.name}
                hint={scheme.org}
                groups={groups}
                values={scheme}
                variant="ghost"
                size="icon"
              >
                <Pencil aria-hidden strokeWidth={1.75} />
                <span className="sr-only">{t("catalog.edit", { name: scheme.name })}</span>
              </EditSheet>
              <LiveSwitch
                label={t("promotions.turnOn", { name: scheme.name })}
                checked={scheme.is_active}
                kind="entity"
                target={{ entity: "scheme", id: scheme.id }}
                field="is_active"
              />
            </span>
          </PlainRow>
        ))}
      </ListPanel>
    </>
  );
}
