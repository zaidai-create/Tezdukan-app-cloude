"use client";

import { FileWarning, IdCard } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCnic } from "@/features/onboarding/schemas";
import { useDocuments } from "./queries";
import type { DocumentViews } from "./types";

/** CNIC, tax numbers and the three photos. A photo opens full size in a new tab. */
export function Documents({ documents }: { documents: DocumentViews | null }) {
  const t = useTranslations("admin.approvals");
  if (!documents) {
    return (
      <p className="flex items-center gap-2.5 text-base text-muted">
        <FileWarning aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
        {t("noDocuments")}
      </p>
    );
  }
  const photos = [
    { key: "front", label: t("cnicFront"), url: documents.front },
    { key: "back", label: t("cnicBack"), url: documents.back },
    { key: "place", label: t("placePhoto"), url: documents.place },
  ];
  const numbers = [
    { label: t("cnic"), value: formatCnic(documents.cnic) },
    { label: t("ntn"), value: documents.ntn },
    { label: t("strn"), value: documents.strn },
  ];
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-base">
        {numbers.map((number) =>
          number.value ? (
            <div key={number.label} className="flex items-baseline gap-2">
              <dt className="text-muted">{number.label}</dt>
              <dd className="num font-semibold text-ink select-all">
                <bdi dir="ltr">{number.value}</bdi>
              </dd>
            </div>
          ) : null,
        )}
      </dl>
      <ul className="grid grid-cols-3 gap-2.5">
        {photos.map((photo) => (
          <li key={photo.key} className="flex min-w-0 flex-col gap-1">
            {photo.url ? (
              <a
                href={photo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block aspect-[4/3] overflow-hidden rounded-md bg-image-surface outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {/* A private photo behind a link that expires: the image optimiser would keep
                    a copy of it, so the browser loads it straight from the store. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.url} alt={photo.label} className="size-full object-cover" />
              </a>
            ) : (
              <span className="glass-well flex aspect-[4/3] items-center justify-center rounded-md text-muted">
                <FileWarning aria-hidden className="size-5" strokeWidth={1.75} />
              </span>
            )}
            <span className="truncate text-sm text-muted">{photo.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Kept closed until someone needs them: these are private papers. */
export function DocumentsOnDemand({ entity, id }: { entity: "shop" | "org"; id: string }) {
  const t = useTranslations("admin");
  const [asked, setAsked] = useState(false);
  const { data, isPending, isError, refetch } = useDocuments(entity, id, asked);

  if (!asked) {
    return (
      <Button variant="secondary" size="sm" className="w-fit" onClick={() => setAsked(true)}>
        <IdCard aria-hidden strokeWidth={1.75} />
        {t("approvals.show")}
      </Button>
    );
  }
  if (isError) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-base text-muted">
        {t("list.documentsFailed")}
        <Button variant="secondary" size="sm" onClick={() => void refetch()}>
          {t("list.retry")}
        </Button>
      </div>
    );
  }
  if (isPending) return <Skeleton className="h-36 rounded-md" />;
  return <Documents documents={data ?? null} />;
}
