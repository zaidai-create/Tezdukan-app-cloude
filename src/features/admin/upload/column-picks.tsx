"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import { useId } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fieldsOf, headRow, type UploadKind } from "./columns";
import type { Table } from "./table";

const NONE = "none";

/** Each column of the file with an example from it, and what it is in TezDukan. */
export function ColumnPicks({
  kind,
  table,
  picks,
  labels,
  disabled,
  onPick,
}: {
  kind: UploadKind;
  table: Table;
  picks: (string | null)[];
  labels: Record<string, string>;
  disabled: boolean;
  onPick: (picks: (string | null)[]) => void;
}) {
  const t = useTranslations("admin.upload");
  const base = useId();
  const top = headRow(table);
  const heads = table[top] ?? [];
  return (
    <ul className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {heads.map((head, column) => {
        const example = table.slice(top + 1).find((cells) => cells[column])?.[column];
        if (head === "" && !example) return null;
        const pick = picks[column] ?? null;
        const id = `${base}-${column}`;
        const name = head || t("column", { number: column + 1 });
        return (
          <li key={id} className="min-w-0">
            <label htmlFor={id} className="block truncate text-sm font-semibold text-ink">
              <bdi>{name}</bdi>
              {example ? (
                <span className="font-normal text-muted">
                  {" · "}
                  <bdi>{example}</bdi>
                </span>
              ) : null}
            </label>
            <Select
              value={pick ?? NONE}
              disabled={disabled}
              onValueChange={(next) =>
                onPick(
                  picks.map((other, at) => {
                    if (at === column) return next === NONE ? null : next;
                    // One field comes from one column.
                    return other === next ? null : other;
                  }),
                )
              }
            >
              <SelectTrigger id={id} className={cn("mt-1.5", !pick && "text-muted")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("leaveOut")}</SelectItem>
                {fieldsOf(kind).map((field) => (
                  <SelectItem key={field.id} value={field.id}>
                    {labels[field.id]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </li>
        );
      })}
    </ul>
  );
}
