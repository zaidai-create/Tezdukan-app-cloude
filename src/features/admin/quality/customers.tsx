import { ShieldCheck, ShieldQuestion } from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { type AdminAccess, hasDesk } from "../access";
import { hrefWith, oneOf, pageOf, type Params } from "../core/params";
import { limitFields } from "../crm/fields";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { DownloadButton } from "../ui/download-button";
import { EditSheet } from "../ui/edit-sheet";
import { ListPanel, NothingHere, Pager, PlainRow, RowLink } from "../ui/list";
import { PhoneText } from "../ui/phone-text";
import { Segments } from "../ui/segments";
import { getRisky, RISKY_PER_PAGE, type RiskRow, riskViews } from "./data";

const path = "/admin/quality";
const columns =
  "lg:gap-x-5 lg:grid-cols-[minmax(0,1.8fr)_72px_96px_96px_minmax(0,1fr)_minmax(0,1fr)_136px]";

/** Customers who cost dukans orders, and those the team has made a rule for. */
export async function CustomersTab({
  t,
  params,
  access,
}: {
  t: T;
  params: Params;
  access: AdminAccess;
}) {
  const view = oneOf(riskViews, params.view);
  const page = pageOf(params.page);
  const { rows, total } = await getRisky(view, page);
  const mayEdit = hasDesk(access, "orders", "people");
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Segments
          label={t("quality.tabs.customers")}
          items={riskViews.map((item) => ({
            href: hrefWith(path, {}, { tab: "customers", view: item === "often" ? null : item }),
            label: t(`quality.risk.views.${item}`),
            active: item === view,
          }))}
        />
        {total > 0 && mayEdit ? (
          <span className="ms-auto">
            <DownloadButton href={hrefWith("/admin/export/risky", {}, { view })} />
          </span>
        ) : null}
      </div>
      <p className="px-1 text-sm text-pretty text-muted">{t(`quality.risk.hints.${view}`)}</p>
      {rows.length === 0 ? (
        <div className="glass-panel rounded-xl">
          <NothingHere
            icon={view === "often" ? ShieldCheck : ShieldQuestion}
            title={t(`quality.risk.empty.${view}`)}
            hint={t(`quality.risk.emptyHints.${view}`)}
          />
        </div>
      ) : (
        <ListPanel
          label={t(`quality.risk.views.${view}`)}
          columns={columns}
          titles={[
            { label: t("fields.name") },
            { label: t("kpi.orders"), end: true },
            { label: t("quality.risk.cancelled"), end: true },
            { label: t("quality.risk.notTaken"), end: true },
            { label: t("quality.risk.worth"), end: true },
            { label: t("fields.limits") },
            { label: "" },
          ]}
          footer={
            <Pager
              path={path}
              params={{ ...params, tab: "customers" }}
              page={page}
              size={RISKY_PER_PAGE}
              total={total}
            />
          }
        >
          {rows.map((row) => (
            <Customer key={row.id} t={t} row={row} mayEdit={mayEdit} />
          ))}
        </ListPanel>
      )}
    </>
  );
}

function Customer({ t, row, mayEdit }: { t: T; row: RiskRow; mayEdit: boolean }) {
  const name = row.name || t("users.noName");
  const rule = [
    row.order_paisa === null ? null : t("quality.risk.upTo", { amount: formatRs(row.order_paisa) }),
    row.open_orders === null ? null : t("quality.risk.atOnce", { count: row.open_orders }),
  ].filter(Boolean);
  return (
    <PlainRow columns={columns}>
      <div className="min-w-0">
        <RowLink href={`/admin/users/${row.id}`}>
          <span dir="auto" className="block truncate match-parent text-base font-semibold text-ink">
            {name}
          </span>
        </RowLink>
        <span className="block truncate text-sm text-muted">
          {row.phone ? <PhoneText phone={row.phone} /> : "–"}
          {row.last_at ? (
            <>
              {" · "}
              <Ago value={row.last_at} />
            </>
          ) : null}
        </span>
        <span className="num mt-0.5 block text-sm text-ink lg:hidden">
          {t("quality.risk.short", {
            cancelled: row.cancelled,
            taken: row.not_taken,
            all: row.orders,
          })}
        </span>
      </div>
      <span className="num hidden text-end text-base text-ink lg:block">
        {formatNumber(row.orders)}
      </span>
      <span className="num hidden text-end text-base text-ink lg:block">
        {formatNumber(row.cancelled)}
      </span>
      <span className="num hidden text-end text-base text-ink lg:block">
        {formatNumber(row.not_taken)}
      </span>
      <span className="num hidden text-end text-base font-semibold text-ink lg:block">
        {formatRs(row.lost_paisa)}
      </span>
      <span className="flex min-w-0 flex-col items-start gap-1 max-lg:col-span-2 max-lg:row-start-2 max-lg:flex-row max-lg:flex-wrap max-lg:items-center">
        {row.blocked ? (
          <StatusBadge tone="danger">{t("fields.blocked")}</StatusBadge>
        ) : row.limits === "normal" ? (
          <span className="text-sm text-muted max-lg:hidden">{t("options.limits.normal")}</span>
        ) : (
          <StatusBadge
            tone={row.limits === "own" ? "warning" : "success"}
            icon={row.limits === "own" ? ShieldQuestion : ShieldCheck}
          >
            {t(`options.limits.${row.limits}`)}
          </StatusBadge>
        )}
        {row.limits === "own" && rule.length > 0 ? (
          <span className="num text-sm text-muted">{rule.join(" · ")}</span>
        ) : null}
      </span>
      {mayEdit ? (
        <span className="relative z-10 justify-self-end">
          <EditSheet
            entity="person_limits"
            id={row.id}
            title={t("crm.limits.title")}
            hint={name}
            groups={limitFields(t)}
            values={{
              limits: row.limits,
              order_paisa: row.order_paisa,
              open_orders: row.open_orders,
            }}
            variant="secondary"
            size="sm"
          >
            {t("quality.risk.limit")}
          </EditSheet>
        </span>
      ) : (
        <span />
      )}
    </PlainRow>
  );
}
