"use client";

import { cn } from "cn";
import { FileDown, FileUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toCsv } from "../core/csv";
import { fieldsOf, MOST_ROWS, type UploadKind } from "./columns";
import { readFile } from "./read-file";
import { saveFile } from "./save-file";
import { parseText, type Table } from "./table";

/** Choose a file, drop one here, or paste cells copied in Excel. */
export function FileBox({
  kind,
  labels,
  onOpen,
}: {
  kind: UploadKind;
  labels: Record<string, string>;
  onOpen: (name: string, table: Table) => void;
}) {
  const t = useTranslations("admin.upload");
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const answer = await readFile(file);
    setBusy(false);
    if (answer.ok) onOpen(file.name, answer.table);
    else toast.error(t(`files.${answer.why}`));
  };

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea")) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.includes("\n")) return;
      event.preventDefault();
      onOpen(t("pasted"), parseText(text));
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [onOpen, t]);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void take(event.dataTransfer.files[0]);
  };

  return (
    <section
      aria-label={t("choose")}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn(
        "glass-panel rounded-xl p-3 transition-colors duration-200 ease-out",
        over && "bg-primary-soft",
      )}
    >
      <div
        className={cn(
          "flex min-h-80 flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center",
          over ? "border-primary" : "border-glass-line",
        )}
      >
        <span className="glass-well mb-5 flex size-16 items-center justify-center rounded-full text-primary-strong">
          <FileUp aria-hidden className="size-7" strokeWidth={1.75} />
        </span>
        <p className="font-heading text-xl font-semibold text-ink">{t("drop")}</p>
        <p className="mt-1 max-w-md text-base text-muted">{t("dropHint", { most: MOST_ROWS })}</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button size="md" loading={busy} onClick={() => input.current?.click()}>
            {t("choose")}
          </Button>
          <Button
            variant="ghost"
            size="md"
            className="glass-chip"
            onClick={() =>
              saveFile(
                `${t(`${kind}.template`)}.csv`,
                toCsv([fieldsOf(kind).map((field) => labels[field.id] ?? field.id)]),
              )
            }
          >
            <FileDown aria-hidden strokeWidth={1.75} />
            {t("template")}
          </Button>
        </div>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          tabIndex={-1}
          aria-label={t("choose")}
          onChange={(event) => {
            void take(event.target.files?.[0]);
            // The same file chosen again after a correction must count as a new choice.
            event.target.value = "";
          }}
        />
      </div>
    </section>
  );
}
