import { FileSpreadsheet, ListChecks } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { getAdminAccess, hasDesk } from "../access";
import { getColleagues } from "../crm/data";
import { colleagueOptions } from "../crm/fields";
import { Ago } from "../ui/ago";
import { DownloadButton } from "../ui/download-button";
import { NothingHere } from "../ui/list";
import { AdminPage, AdminPageSkeleton, NotYourDesk } from "../ui/page";
import { Panel } from "../ui/panel";
import type { UploadKind } from "./columns";
import { getUploads } from "./data";
import { TakeBackButton } from "./take-back";
import { Uploader } from "./uploader";

const places = {
  product: { path: "/admin/catalog", desk: "catalog", list: "/admin/export/products" },
  lead: { path: "/admin/crm", desk: "crm", list: "/admin/export/leads" },
} as const;

/** Many products or leads at once, from an Excel file. */
export function UploadPage({ kind }: { kind: UploadKind }) {
  return (
    <Suspense fallback={<AdminPageSkeleton rows={6} />}>
      <Upload kind={kind} />
    </Suspense>
  );
}

async function Upload({ kind }: { kind: UploadKind }) {
  const { path, desk, list } = places[kind];
  const access = await getAdminAccess(`${path}/upload`);
  if (!hasDesk(access, desk)) return <NotYourDesk />;
  const [t, uploads, colleagues] = await Promise.all([
    getTranslations("admin"),
    getUploads(kind),
    kind === "lead" ? getColleagues() : [],
  ]);
  return (
    <AdminPage
      title={t(`upload.${kind}.title`)}
      hint={t(`upload.${kind}.hint`)}
      back={{ href: path, label: t(kind === "product" ? "catalog.title" : "crm.title") }}
    >
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Uploader
          kind={kind}
          people={colleagueOptions(t, colleagues)}
          me={colleagues.find((person) => person.me)?.id ?? null}
        />
        <div className="grid grid-cols-1 gap-5">
          <Panel icon={ListChecks} colour="ocean" title={t("upload.how")}>
            <ul className="flex list-disc flex-col gap-2 ps-5 text-base text-ink">
              <li>{t(`upload.${kind}.match`)}</li>
              <li>{t("upload.empty")}</li>
              <li>{t("upload.first")}</li>
              <li>{t(`upload.${kind}.own`)}</li>
            </ul>
            <div className="mt-4 empty:hidden">
              <DownloadButton href={list} />
            </div>
          </Panel>
          <Panel
            icon={FileSpreadsheet}
            colour="teal"
            title={t("upload.past")}
            hint={t("upload.pastHint")}
            flush
          >
            {uploads.length === 0 ? (
              <NothingHere icon={FileSpreadsheet} title={t("upload.noPast")} className="py-8" />
            ) : (
              <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
                {uploads.map((upload) => (
                  <li key={upload.id} className="flex flex-col gap-1 px-4 py-3 lg:px-5">
                    <div className="flex items-center justify-between gap-3">
                      <p
                        dir="auto"
                        className="min-w-0 truncate match-parent text-base font-semibold text-ink"
                      >
                        {upload.file}
                      </p>
                      {upload.undone_at ? (
                        <StatusBadge tone="neutral">{t("upload.takenBack")}</StatusBadge>
                      ) : null}
                    </div>
                    <p className="num text-sm text-ink/80">
                      {t("upload.counts", {
                        added: upload.added,
                        changed: upload.changed,
                        left: upload.left_out,
                      })}
                    </p>
                    <div className="flex items-center justify-between gap-3">
                      <p className="min-w-0 text-sm text-muted">
                        <bdi>{upload.by ?? t("log.system")}</bdi> · <Ago value={upload.at} />
                      </p>
                      {upload.undone_at || upload.added + upload.changed === 0 ? null : (
                        <TakeBackButton id={upload.id} file={upload.file} kind={kind} />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </AdminPage>
  );
}
