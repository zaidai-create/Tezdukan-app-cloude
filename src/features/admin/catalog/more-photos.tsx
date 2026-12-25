"use client";

import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { storageUrl } from "@/features/ordering/images";
import { uploadImage } from "@/lib/images/upload";
import type { Change } from "../core/types";
import { useChanges } from "../ui/use-changes";
import { removeFromCatalog } from "./actions";

const MOST = 6;

const adding = (product: string, path: string, place: number): Change => ({
  kind: "entity",
  target: { entity: "photo", id: null },
  patch: { master_product_id: product, path, sort_order: place },
});

/** The back of the pack, the label up close: shoppers swipe through them after the first photo. */
export function MorePhotos({
  product,
  name,
  photos,
}: {
  product: string;
  name: string;
  photos: { id: string; path: string }[];
}) {
  const t = useTranslations("admin");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { run, explain } = useChanges();

  const add = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy("new");
    try {
      const paths = await Promise.all(
        [...files]
          .slice(0, MOST - photos.length)
          .map((file) => uploadImage("product-images", "master", file, 1024)),
      );
      await run(
        paths.map((path, index) => adding(product, path, photos.length + index + 1)),
        t("saved.added"),
      );
    } catch {
      toast.error(t("photo.failed"));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async (photo: { id: string; path: string }, place: number) => {
    setBusy(photo.id);
    const answer = await removeFromCatalog("product_images", photo.id).catch(() => null);
    setBusy(null);
    if (!answer?.ok) {
      toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    toast.success(t("photo.removed"), {
      duration: 8000,
      action: {
        label: t("saved.undo"),
        onClick: () => void run([adding(product, photo.path, place)], t("saved.undone")),
      },
    });
  };

  return (
    <ul className="flex flex-wrap gap-3">
      {photos.map((photo, index) => (
        <li key={photo.id} className="relative">
          <span className="relative block size-24 overflow-hidden rounded-md bg-image-surface">
            <Image
              src={storageUrl(photo.path) ?? ""}
              alt={t("photo.numbered", { name, place: String(index + 2) })}
              fill
              sizes="96px"
              className="object-contain p-1.5"
            />
            {busy === photo.id ? (
              <span className="absolute inset-0 flex items-center justify-center bg-overlay text-on-forest">
                <LoaderCircle aria-hidden className="size-6 animate-spin" strokeWidth={1.75} />
              </span>
            ) : null}
          </span>
          <button
            type="button"
            aria-label={t("photo.removeOne", { place: String(index + 2) })}
            disabled={busy !== null}
            onClick={() => void remove(photo, index + 1)}
            className="absolute -end-2.5 -top-2.5 flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-7 items-center justify-center rounded-full border border-border bg-surface text-ink shadow-card">
              <X aria-hidden className="size-4" strokeWidth={2} />
            </span>
          </button>
        </li>
      ))}
      {photos.length < MOST ? (
        <li>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => input.current?.click()}
            className="relative flex size-24 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border-strong bg-glass-well text-sm font-semibold text-muted transition-colors outline-none hover:border-primary hover:text-primary-strong focus-visible:ring-2 focus-visible:ring-ring"
          >
            {busy === "new" ? (
              <LoaderCircle aria-hidden className="size-6 animate-spin" strokeWidth={1.75} />
            ) : (
              <ImagePlus aria-hidden className="size-6" strokeWidth={1.75} />
            )}
            {t("photo.more")}
          </button>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(event) => void add(event.target.files)}
          />
        </li>
      ) : null}
    </ul>
  );
}
