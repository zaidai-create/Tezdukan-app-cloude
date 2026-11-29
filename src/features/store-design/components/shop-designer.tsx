"use client";

import { cn } from "cn";
import { Check, ImagePlus, X } from "lucide-react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { PhotoPicker } from "@/components/commerce/photo-picker";
import { Button } from "@/components/ui/button";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { Textarea } from "@/components/ui/textarea";
import { storageUrl } from "@/features/ordering/images";
import { haptic } from "@/lib/haptics";
import { formatRs } from "@/lib/money";
import { saveShopDesign } from "../actions";
import type { BrandTheme, ShopDesign } from "../schemas";
import { BrandPreview, ThemeSwatches } from "./parts";

const MAX = 8;

/**
 * The store editor, like a theme customiser: change anything below and the preview at the top
 * follows at once; one Save publishes it to the dukan's page.
 */
export function ShopDesigner({
  shopId,
  name,
  tagline,
  coverPath,
  logoPath,
  design,
}: {
  shopId: string;
  name: string;
  tagline: string | null;
  coverPath: string | null;
  logoPath: string | null;
  design: ShopDesign;
}) {
  const t = useTranslations("storeDesign");
  const [theme, setTheme] = useState<BrandTheme>(design.theme);
  const [announcement, setAnnouncement] = useState(design.announcement ?? "");
  const [gallery, setGallery] = useState<{ path: string; url: string }[]>(
    design.gallery_paths.map((path) => ({ path, url: storageUrl(path, "shop-media") ?? "" })),
  );
  const [featured, setFeatured] = useState<string[]>(
    design.products.filter((p) => p.featured).map((p) => p.id),
  );
  const [saving, startSaving] = useTransition();

  const toggle = (id: string) => {
    haptic("tap");
    setFeatured((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length >= MAX) {
        toast(t("picksLimit", { count: MAX }));
        return current;
      }
      return [...current, id];
    });
  };

  const save = () =>
    startSaving(async () => {
      const result = await saveShopDesign({
        theme,
        announcement,
        galleryPaths: gallery.map((photo) => photo.path),
        featured,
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
        <p className="text-sm font-semibold text-muted">{t("preview")}</p>
        <BrandPreview
          theme={theme}
          name={name}
          tagline={tagline}
          coverUrl={storageUrl(coverPath, "shop-media")}
          logoUrl={storageUrl(logoPath, "shop-media")}
          announcement={announcement.trim() || null}
          galleryUrls={gallery.map((photo) => photo.url)}
        />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-ink">{t("theme")}</h2>
          <p className="text-sm text-muted">{t("themeHint")}</p>
        </div>
        <ThemeSwatches value={theme} onChange={setTheme} />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-ink">{t("announcement")}</h2>
          <p className="text-sm text-muted">{t("announcementHint")}</p>
        </div>
        <Textarea
          aria-label={t("announcement")}
          rows={2}
          maxLength={280}
          value={announcement}
          onChange={(event) => setAnnouncement(event.target.value)}
          placeholder={t("announcementPlaceholder")}
        />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-ink">{t("gallery")}</h2>
          <p className="text-sm text-muted">{t("galleryHint", { count: MAX })}</p>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {gallery.map((photo) => (
            <span
              key={photo.path}
              className="relative aspect-square overflow-hidden rounded-xl bg-subtle"
            >
              <Image
                src={photo.url}
                alt=""
                fill
                sizes="25vw"
                unoptimized={photo.url.startsWith("blob:")}
                className="object-cover"
              />
              <button
                type="button"
                aria-label={t("removePhoto")}
                onClick={() => setGallery((list) => list.filter((p) => p.path !== photo.path))}
                className="absolute end-1 top-1 flex size-8 items-center justify-center rounded-full bg-surface/95 text-ink shadow-card"
              >
                <X aria-hidden className="size-4" />
              </button>
            </span>
          ))}
          {gallery.length < MAX ? (
            <PhotoPicker
              bucket="shop-media"
              folder={`shop/${shopId}/gallery`}
              maxSide={1400}
              label={t("addPhoto")}
              onUploaded={(path, url) => setGallery((list) => [...list, { path, url }])}
              onError={() => toast.error(t("errors.upload"))}
              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border bg-surface text-sm font-semibold text-muted"
            >
              <ImagePlus aria-hidden className="size-6" strokeWidth={1.75} />
              {t("addPhoto")}
            </PhotoPicker>
          ) : null}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold text-ink">{t("picks")}</h2>
          <p className="text-sm text-muted">
            {t("picksHint", { count: MAX, chosen: featured.length })}
          </p>
        </div>
        {design.products.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-muted">
            {t("noProducts")}
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {design.products.map((product) => {
              const on = featured.includes(product.id);
              return (
                <li key={product.id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(product.id)}
                    className={cn(
                      "flex w-full flex-col gap-1 rounded-xl border bg-surface p-1.5 text-start transition-colors",
                      on ? "border-primary ring-2 ring-primary" : "border-border/60",
                    )}
                  >
                    <span className="relative block aspect-square overflow-hidden rounded-lg bg-surface">
                      <Image
                        src={storageUrl(product.image_path) ?? ""}
                        alt=""
                        fill
                        sizes="30vw"
                        className="object-contain"
                      />
                      {on ? (
                        <span className="absolute end-1 top-1 flex size-6 items-center justify-center rounded-full bg-action text-on-action">
                          <Check aria-hidden className="size-4" strokeWidth={2.5} />
                        </span>
                      ) : null}
                    </span>
                    <span className="line-clamp-2 text-xs font-semibold text-ink">
                      {product.name}
                    </span>
                    <span className="num text-xs text-muted">{formatRs(product.price_paisa)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <StickyActionBar className="bottom-[calc(var(--bottom-nav-space,0px)+12px)] lg:bottom-6">
        <Button size="lg" block loading={saving} onClick={save}>
          {t("save")}
        </Button>
      </StickyActionBar>
    </div>
  );
}
