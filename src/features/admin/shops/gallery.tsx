"use client";

import { ImagePlus, LoaderCircle, X } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { storageUrl } from "@/features/ordering/images";
import { uploadImage } from "@/lib/images/upload";
import { useChanges } from "../ui/use-changes";

const MOST = 8;

/** Photos of the dukan itself, shown on its page: the shelves, the counter, the front. */
export function ShopGallery({
  shopId,
  name,
  paths,
  disabled = false,
}: {
  shopId: string;
  name: string;
  paths: string[];
  disabled?: boolean;
}) {
  const t = useTranslations("admin");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { run } = useChanges();

  const save = (next: string[]) =>
    run([
      {
        kind: "entity",
        target: { entity: "storefront", id: shopId },
        patch: { gallery_paths: next },
      },
    ]);

  const add = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy("new");
    try {
      const added = await Promise.all(
        [...files]
          .slice(0, MOST - paths.length)
          .map((file) => uploadImage("shop-media", "platform", file, 1600)),
      );
      await save([...paths, ...added]);
    } catch {
      toast.error(t("photo.failed"));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
      {paths.map((path, index) => (
        <li key={path} className="relative">
          <span className="relative block aspect-[4/3] overflow-hidden rounded-md bg-image-surface">
            <Image
              src={storageUrl(path, "shop-media") ?? ""}
              alt={t("photo.numbered", { name, place: String(index + 1) })}
              fill
              sizes="200px"
              className="object-cover"
            />
            {busy === path ? (
              <span className="absolute inset-0 flex items-center justify-center bg-overlay text-on-forest">
                <LoaderCircle aria-hidden className="size-6 animate-spin" strokeWidth={1.75} />
              </span>
            ) : null}
          </span>
          {disabled ? null : (
            <button
              type="button"
              aria-label={t("photo.removeOne", { place: String(index + 1) })}
              disabled={busy !== null}
              onClick={async () => {
                setBusy(path);
                await save(paths.filter((other) => other !== path));
                setBusy(null);
              }}
              className="absolute -end-2.5 -top-2.5 flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex size-7 items-center justify-center rounded-full border border-border bg-surface text-ink shadow-card">
                <X aria-hidden className="size-4" strokeWidth={2} />
              </span>
            </button>
          )}
        </li>
      ))}
      {paths.length < MOST && !disabled ? (
        <li>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => input.current?.click()}
            className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border-strong bg-glass-well text-sm font-semibold text-muted transition-colors outline-none hover:border-primary hover:text-primary-strong focus-visible:ring-2 focus-visible:ring-ring"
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
