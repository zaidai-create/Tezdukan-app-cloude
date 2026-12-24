import { Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

export const mapButton = "flex size-12 items-center justify-center text-ink active:bg-subtle";

/** Closer and further, under a thumb; `children` are extra buttons in the same capsule. */
export function ZoomButtons({
  onIn,
  onOut,
  children,
}: {
  onIn: () => void;
  onOut: () => void;
  children?: ReactNode;
}) {
  const t = useTranslations("map");
  return (
    <div className="absolute end-3 top-3 z-[1000] flex flex-col overflow-hidden rounded-full border border-border/70 bg-surface shadow-raised">
      <button type="button" aria-label={t("zoomIn")} onClick={onIn} className={mapButton}>
        <Plus aria-hidden className="size-5" strokeWidth={1.75} />
      </button>
      <span aria-hidden className="mx-2 h-px bg-border" />
      <button type="button" aria-label={t("zoomOut")} onClick={onOut} className={mapButton}>
        <Minus aria-hidden className="size-5" strokeWidth={1.75} />
      </button>
      {children}
    </div>
  );
}
