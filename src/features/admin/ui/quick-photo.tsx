"use client";

import { cn } from "cn";
import { Camera, ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { storageUrl } from "@/features/ordering/images";
import { uploadImage } from "@/lib/images/upload";
import { useChanges } from "./use-changes";

/**
 * A picture that is its own button. Without one, a tap opens the gallery or the camera and the
 * photo is live as soon as it is up; with one, a tap shows it large, with Change and Remove.
 */
export function QuickPhoto({
  entity,
  id,
  field,
  bucket,
  folder,
  path,
  name,
  wide = false,
  required = false,
  className,
}: {
  entity: string;
  id: string;
  field: string;
  bucket: "product-images" | "shop-media";
  folder: string;
  path: string | null;
  name: string;
  /** Covers and banners fill their frame; packs and logos sit inside it. */
  wide?: boolean;
  required?: boolean;
  /** Its size, e.g. "size-14". */
  className?: string;
}) {
  const t = useTranslations("admin.photo");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const { run } = useChanges();
  const url = storageUrl(path, bucket);

  const save = (value: string | null) =>
    run([{ kind: "entity", target: { entity, id }, patch: { [field]: value } }]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await save(await uploadImage(bucket, folder, file, wide ? 1600 : 1024));
      setOpen(false);
    } catch {
      toast.error(t("failed"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const frame = cn(
    "relative z-10 flex shrink-0 items-center justify-center overflow-hidden rounded-md transition-[border-color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]",
    className ?? "size-14",
  );
  const wait = busy ? (
    <span className="absolute inset-0 flex items-center justify-center bg-overlay text-on-forest">
      <LoaderCircle aria-hidden className="size-6 animate-spin" strokeWidth={1.75} />
    </span>
  ) : null;

  return (
    <>
      {url ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("open", { name })}
              className={cn(frame, "bg-image-surface")}
            >
              <Image
                src={url}
                alt=""
                fill
                sizes={wide ? "480px" : "160px"}
                className={wide ? "object-cover" : "object-contain p-1"}
              />
              {wait}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="grid w-72 grid-cols-1 gap-3 p-3">
            <span
              className={cn(
                "relative block w-full overflow-hidden rounded-md bg-image-surface",
                wide ? "aspect-[5/2]" : "aspect-square",
              )}
            >
              <Image
                src={url}
                alt={name}
                fill
                sizes="288px"
                className={wide ? "object-cover" : "object-contain p-3"}
              />
              {wait}
            </span>
            <span className="flex gap-2">
              <Button
                size="sm"
                className="flex-1"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                <Camera aria-hidden strokeWidth={1.75} />
                {t("change")}
              </Button>
              {required ? null : (
                <Button
                  size="icon-sm"
                  variant="secondary"
                  disabled={busy}
                  aria-label={t("remove")}
                  onClick={async () => {
                    setOpen(false);
                    await save(null);
                  }}
                >
                  <Trash2 aria-hidden strokeWidth={1.75} />
                </Button>
              )}
            </span>
          </PopoverContent>
        </Popover>
      ) : (
        <button
          type="button"
          aria-label={t("add", { name })}
          disabled={busy}
          onClick={() => input.current?.click()}
          className={cn(
            frame,
            "border border-dashed border-border-strong bg-glass-well text-muted hover:border-primary hover:text-primary-strong",
          )}
        >
          <ImagePlus aria-hidden className="size-6" strokeWidth={1.75} />
          {wait}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => void upload(event.target.files?.[0])}
      />
    </>
  );
}
