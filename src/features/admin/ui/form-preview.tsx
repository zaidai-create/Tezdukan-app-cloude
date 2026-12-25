"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { BannerFace, bannerCard } from "@/features/ordering/components/banner-face";
import { storageUrl } from "@/features/ordering/images";
import type { FieldInput } from "../core/fields";
import { SegmentChoice } from "./segments";

/** What a form can draw above its boxes. */
export type Preview = "banner";

const text = (value: FieldInput | undefined) => (typeof value === "string" ? value.trim() : "");

/** The thing being made, as people will see it in the app, while it is being typed. */
export function FormPreview({ kind, now }: { kind: Preview; now: Record<string, FieldInput> }) {
  switch (kind) {
    case "banner":
      return <BannerPreview now={now} />;
  }
}

function BannerPreview({ now }: { now: Record<string, FieldInput> }) {
  const t = useTranslations("admin");
  const [tongue, setTongue] = useState<"en" | "ur">("en");
  const urdu = tongue === "ur";
  const title = (urdu && text(now.title_ur)) || text(now.title) || t("fields.title");
  return (
    <figure className="grid grid-cols-1 gap-2">
      <figcaption className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-muted">{t("promotions.preview")}</span>
        <SegmentChoice
          label={t("promotions.preview")}
          options={[
            { value: "en", label: t("options.locale.en") },
            { value: "ur", label: t("options.locale.ur") },
          ]}
          value={tongue}
          onChange={(value) => setTongue(value === "ur" ? "ur" : "en")}
        />
      </figcaption>
      <div dir={urdu ? "rtl" : "ltr"} lang={urdu ? "ur" : "en"} className={bannerCard}>
        <BannerFace
          title={title}
          subtitle={urdu ? null : text(now.subtitle) || null}
          image={storageUrl(text(now.image_path) || null)}
          action={urdu ? t("promotions.buttonUr") : t("promotions.buttonEn")}
        />
      </div>
    </figure>
  );
}
