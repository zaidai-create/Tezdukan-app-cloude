"use client";

import { cn } from "cn";
import { CircleCheck, FileDown, ListChecks, Plus, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { toCsv } from "../core/csv";
import { Panel } from "../ui/panel";
import type { UploadKind } from "./columns";
import { saveFile } from "./save-file";
import { type RowState, rowStates } from "./schemas";
import type { Table } from "./table";

export type Line = { n: number; state: RowState; name: string | null; words: string };

const looks: Record<RowState, { tone: StatusTone; icon?: typeof Plus }> = {
  new: { tone: "success", icon: Plus },
  change: { tone: "warning", icon: RefreshCw },
  same: { tone: "neutral" },
  bad: { tone: "danger" },
};
const STEP = 40;

/** How many rows are new, changed, the same or wrong; and each of them, to look through. */
export function Outcome({
  kind,
  lines,
  done,
  heads,
  table,
  actions,
}: {
  kind: UploadKind;
  lines: Line[];
  done: boolean;
  heads: string[];
  table: Table;
  actions: ReactNode;
}) {
  const t = useTranslations("admin.upload");
  const [only, setOnly] = useState<RowState | null>(null);
  const [shown, setShown] = useState(STEP);
  const count = (state: RowState) => lines.filter((line) => line.state === state).length;
  const list = only ? lines.filter((line) => line.state === only) : lines;
  const bad = lines.filter((line) => line.state === "bad");

  return (
    <Panel
      icon={done ? CircleCheck : ListChecks}
      colour="green"
      title={t(done ? "saved" : "will")}
      hint={t(done ? `${kind}.savedHint` : "willHint")}
      action={<div className="flex flex-wrap items-center gap-2">{actions}</div>}
      flush
    >
      <div
        role="group"
        aria-label={t("show")}
        className="grid grid-cols-2 gap-2 px-4 pb-4 sm:grid-cols-4 lg:px-5"
      >
        {rowStates.map((state) => (
          <button
            key={state}
            type="button"
            aria-pressed={only === state}
            disabled={count(state) === 0}
            onClick={() => {
              setOnly(only === state ? null : state);
              setShown(STEP);
            }}
            className={cn(
              "glass-well flex min-h-16 flex-col items-start justify-center rounded-lg px-4 py-2.5 text-start transition-colors duration-150 ease-out outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary-soft",
              count(state) === 0 && "opacity-60",
            )}
          >
            <span
              className={cn(
                "num text-2xl font-bold text-ink",
                state === "bad" && count(state) > 0 && "text-danger-ink",
              )}
            >
              {count(state)}
            </span>
            <span className="text-sm text-muted">
              {t(`${done ? "wereStates" : "states"}.${state}`)}
            </span>
          </button>
        ))}
      </div>
      {bad.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-glass-line px-4 py-2.5 lg:px-5">
          <p className="min-w-0 flex-1 basis-60 text-sm text-muted">{t("badHint")}</p>
          <Button
            variant="ghost"
            size="sm"
            className="-me-3"
            onClick={() =>
              saveFile(
                `${t("badFile")}.csv`,
                toCsv([
                  [...heads, t("whatIsWrong")],
                  ...bad.map((line) => [
                    ...heads.map((_, column) => table[line.n - 1]?.[column] ?? ""),
                    line.words,
                  ]),
                ]),
              )
            }
          >
            <FileDown aria-hidden strokeWidth={1.75} />
            {t("badGet")}
          </Button>
        </div>
      ) : null}
      <ul className="flex flex-col divide-y divide-glass-line border-t border-glass-line">
        {list.slice(0, shown).map((line) => {
          const { tone, icon } = looks[line.state];
          return (
            <li
              key={line.n}
              className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 px-4 py-2.5 lg:grid-cols-[44px_minmax(0,1fr)_minmax(0,1.4fr)_96px] lg:px-5"
            >
              <span className="num hidden text-sm text-muted lg:block">{line.n}</span>
              <p
                dir="auto"
                className="min-w-0 truncate match-parent text-base font-semibold text-ink"
              >
                {line.name ?? t("noName")}
              </p>
              <p
                className={cn(
                  "num order-last col-span-2 min-w-0 text-sm text-pretty break-words lg:order-none lg:col-span-1",
                  line.state === "bad" ? "text-danger-ink" : "text-ink/80",
                )}
              >
                <span className="text-muted lg:hidden">{t("row", { number: line.n })} · </span>
                {line.words || t("nothingNew")}
              </p>
              <StatusBadge tone={tone} icon={icon} className="justify-self-end">
                {t(`marks.${line.state}`)}
              </StatusBadge>
            </li>
          );
        })}
      </ul>
      {list.length > shown ? (
        <div className="border-t border-glass-line p-3 text-center">
          <Button variant="ghost" size="sm" onClick={() => setShown(shown + STEP * 3)}>
            {t("more", { count: list.length - shown })}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
