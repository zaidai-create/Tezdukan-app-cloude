"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useChanges } from "./use-changes";

/**
 * One place up or down. The whole list is numbered again, so rows that shared a number (or had
 * none) end up where the screen shows them; only the ones that moved are saved.
 */
export function MoveRow({
  entity,
  rows,
  id,
  name,
}: {
  entity: string;
  /** Every row of the same list, in the order shown. */
  rows: { id: string; sort_order: number }[];
  id: string;
  name: string;
}) {
  const t = useTranslations("admin.form");
  const { run, pending } = useChanges();
  const index = rows.findIndex((row) => row.id === id);
  const move = (to: number) => {
    const next = [...rows];
    const [row] = next.splice(index, 1);
    if (!row) return;
    next.splice(to, 0, row);
    void run(
      next.flatMap((item, place) =>
        item.sort_order === place + 1
          ? []
          : [
              {
                kind: "entity" as const,
                target: { entity, id: item.id },
                patch: { sort_order: place + 1 },
              },
            ],
      ),
    );
  };
  const arrow =
    "flex size-10 items-center justify-center rounded-full text-muted transition-colors outline-none hover:bg-glass-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30";
  return (
    <span className="relative z-10 flex items-center">
      <button
        type="button"
        aria-label={t("moveUp", { name })}
        disabled={pending || index <= 0}
        onClick={() => move(index - 1)}
        className={arrow}
      >
        <ArrowUp aria-hidden className="size-[18px]" strokeWidth={1.75} />
      </button>
      <button
        type="button"
        aria-label={t("moveDown", { name })}
        disabled={pending || index === rows.length - 1}
        onClick={() => move(index + 1)}
        className={arrow}
      >
        <ArrowDown aria-hidden className="size-[18px]" strokeWidth={1.75} />
      </button>
    </span>
  );
}
