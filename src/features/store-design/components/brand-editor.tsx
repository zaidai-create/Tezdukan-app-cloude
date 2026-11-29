"use client";

import { Camera, ImagePlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { PhotoPicker } from "@/components/commerce/photo-picker";
import { Button } from "@/components/ui/button";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { Textarea } from "@/components/ui/textarea";
import { storageUrl } from "@/features/ordering/images";
import { haptic } from "@/lib/haptics";
import { saveOrgBrand } from "../actions";
import type { BrandTheme, OrgBrand } from "../schemas";
import { BrandPreview, ThemeSwatches } from "./parts";

/** A distributor's page as dukandars see it: theme colour, banner, logo and a line about it. */
export function BrandEditor({ brand }: { brand: OrgBrand }) {
  const t = useTranslations("storeDesign");
  const [theme, setTheme] = useState<BrandTheme>(brand.theme);
  const [description, setDescription] = useState(brand.description ?? "");
  const [cover, setCover] = useState<{ path?: string; url: string | null }>({
    url: storageUrl(brand.cover_path, "shop-media"),
  });
  const [logo, setLogo] = useState<{ path?: string; url: string | null }>({
    url: storageUrl(brand.logo_path, "shop-media"),
  });
  const [saving, startSaving] = useTransition();
  const folder = `org/${brand.id}/brand`;
  const failed = () => toast.error(t("errors.upload"));

  const save = () =>
    startSaving(async () => {
      const result = await saveOrgBrand({
        theme,
        description,
        logoPath: logo.path,
        coverPath: cover.path,
      });
      if (!result.ok) {
        haptic("warning");
        toast.error(t(`errors.${result.error}`));
        return;
      }
      haptic("success");
      toast.success(t("saved"));
    });

  return (
    <div className="flex flex-col gap-6 pb-28">
      <section className="flex flex-col gap-2">
        <p className="text-sm font-semibold text-muted">{t("previewDistributor")}</p>
        <BrandPreview
          theme={theme}
          name={brand.name}
          tagline={description.trim() || null}
          coverUrl={cover.url}
          logoUrl={logo.url}
        />
        <div className="grid grid-cols-2 gap-2">
          <PhotoPicker
            bucket="shop-media"
            folder={folder}
            maxSide={1600}
            label={t("banner")}
            onUploaded={(path, url) => setCover({ path, url })}
            onError={failed}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-sm font-semibold text-ink"
          >
            <ImagePlus aria-hidden className="size-5" strokeWidth={1.75} />
            {t("banner")}
          </PhotoPicker>
          <PhotoPicker
            bucket="shop-media"
            folder={folder}
            maxSide={600}
            label={t("logo")}
            onUploaded={(path, url) => setLogo({ path, url })}
            onError={failed}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-sm font-semibold text-ink"
          >
            <Camera aria-hidden className="size-5" strokeWidth={1.75} />
            {t("logo")}
          </PhotoPicker>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-ink">{t("theme")}</h2>
          <p className="text-sm text-muted">{t("themeHintDistributor")}</p>
        </div>
        <ThemeSwatches value={theme} onChange={setTheme} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-lg font-bold text-ink">{t("about")}</h2>
        <Textarea
          aria-label={t("about")}
          rows={3}
          maxLength={500}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder={t("aboutPlaceholderDistributor")}
        />
      </section>

      <StickyActionBar className="bottom-[calc(var(--bottom-nav-space,0px)+12px)] lg:bottom-6">
        <Button size="lg" block loading={saving} onClick={save}>
          {t("save")}
        </Button>
      </StickyActionBar>
    </div>
  );
}
