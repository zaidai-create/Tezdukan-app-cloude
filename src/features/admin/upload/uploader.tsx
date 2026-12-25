"use client";

import { FileSpreadsheet, SaveAll, TableProperties } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { haptic } from "@/lib/haptics";
import type { Option } from "../core/fields";
import { usePin } from "../lock/pin-gate";
import { Field } from "../ui/fields";
import { Note } from "../ui/note";
import { Panel, Row, Rows } from "../ui/panel";
import { lookAtRows, saveRows } from "./actions";
import { ColumnPicks } from "./column-picks";
import {
  countRows,
  fieldsOf,
  guessColumns,
  headRow,
  MOST_ROWS,
  PART,
  toRows,
  type UploadKind,
  type UploadRow,
} from "./columns";
import { FileBox } from "./file-box";
import { type Line, Outcome } from "./outcome";
import type { Answer } from "./schemas";
import type { Table } from "./table";
import { TakeBackButton } from "./take-back";
import { useRowWords } from "./use-row-words";

type Sheet = { name: string; table: Table; picks: (string | null)[] };
type Options = { addBrands: boolean; assignedTo: string | null };
/** Every row was tried; or `saved`: it is in, and this is what happened. */
type Checked = ReturnType<typeof toRows> & { answers: Answer[] };
type Work = { doing: "look" | "save"; done: number; total: number };

const partsOf = (rows: UploadRow[]): UploadRow[][] =>
  Array.from({ length: Math.ceil(rows.length / PART) }, (_, at) =>
    rows.slice(at * PART, (at + 1) * PART),
  );

/** Choose a file, see what it would do row by row, then save it. */
export function Uploader({
  kind,
  people,
  me,
}: {
  kind: UploadKind;
  people: Option[];
  me: string | null;
}) {
  const t = useTranslations("admin");
  const words = useRowWords(kind);
  const { ensurePin, withPin } = usePin();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [options, setOptions] = useState<Options>({ addBrands: true, assignedTo: me });
  const [checked, setChecked] = useState<Checked | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [saved, setSaved] = useState<{ id: string; whole: boolean } | null>(null);
  /** Only the newest check may write its answer: a column changed meanwhile starts another. */
  const run = useRef(0);

  const labels = Object.fromEntries(
    fieldsOf(kind).map((field) => [field.id, words.label(field.id)]),
  );

  // A half-saved file is easy to finish, but nobody should leave by accident.
  const saving = work?.doing === "save";
  useEffect(() => {
    if (!saving) return;
    const stay = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [saving]);

  const check = async (next: Sheet, wanted: Options) => {
    run.current += 1;
    const mine = run.current;
    setSheet(next);
    setOptions(wanted);
    setSaved(null);
    if (!next.picks.includes("name")) {
      setChecked(null);
      setWork(null);
      return;
    }
    const found = toRows(kind, next.table, next.picks);
    const answers: Answer[] = [];
    setWork({ doing: "look", done: 0, total: found.rows.length });
    for (const rows of partsOf(found.rows)) {
      const answer = await withPin(() => lookAtRows({ kind, rows, ...wanted }).catch(() => null));
      if (mine !== run.current) return;
      if (!answer?.ok) {
        setWork(null);
        setChecked(null);
        toast.error(t(`errors.${answer?.error ?? "generic"}`));
        return;
      }
      answers.push(...answer.answers);
      setWork({ doing: "look", done: answers.length, total: found.rows.length });
    }
    setWork(null);
    setChecked({ ...found, answers });
  };

  const open = (name: string, table: Table) => {
    const count = countRows(table);
    if (count === 0) return toast.error(t("upload.files.nothing"));
    if (count > MOST_ROWS) return toast.error(t("upload.files.many", { most: MOST_ROWS, count }));
    const picks = guessColumns(kind, table[headRow(table)] ?? [], labels);
    void check({ name, table, picks }, options);
  };

  const save = async () => {
    if (!sheet || !checked || !(await ensurePin())) return;
    const id = saved?.id ?? crypto.randomUUID();
    // Rows the check refused are not sent: they were shown with their reason.
    const bad = new Set(
      checked.answers.filter((item) => item.state === "bad").map((item) => item.n),
    );
    const kept = checked.answers.filter((item) => item.state === "bad");
    const parts = partsOf(checked.rows.filter((row) => !bad.has(row.n)));
    const total = checked.rows.length - bad.size;
    const answers: Answer[] = [];
    setWork({ doing: "save", done: 0, total });
    for (const [at, rows] of parts.entries()) {
      const answer = await withPin(() =>
        saveRows(
          {
            kind,
            rows,
            ...options,
            id,
            file: sheet.name.slice(0, 160),
            count: countRows(sheet.table),
            left: checked.problems.length + bad.size,
          },
          at === parts.length - 1,
        ).catch(() => null),
      );
      if (!answer?.ok) {
        setWork(null);
        setSaved({ id, whole: false });
        toast.error(t(`errors.${answer?.error ?? "generic"}`));
        return;
      }
      answers.push(...answer.answers);
      setWork({ doing: "save", done: answers.length, total });
    }
    setWork(null);
    setChecked({ ...checked, answers: [...answers, ...kept] });
    setSaved({ id, whole: true });
    haptic("success");
  };

  const reset = () => {
    run.current += 1;
    setSheet(null);
    setChecked(null);
    setWork(null);
    setSaved(null);
  };

  if (!sheet) return <FileBox kind={kind} labels={labels} onOpen={open} />;

  const lines = checked ? linesOf(checked, words) : [];
  const count = (state: Line["state"]) => lines.filter((line) => line.state === state).length;
  const ready = count("new") + count("change");
  const nameless = !sheet.picks.includes("name");

  return (
    <div className="grid grid-cols-1 gap-5">
      <Panel
        icon={FileSpreadsheet}
        colour="green"
        title={<bdi>{sheet.name}</bdi>}
        hint={t("upload.rows", { count: countRows(sheet.table) })}
        action={
          <Button variant="ghost" size="sm" disabled={saving} onClick={reset}>
            {t("upload.another")}
          </Button>
        }
      >
        {saved?.whole ? null : (
          <Rows className="-mx-4 -mb-4 lg:-mx-5 lg:-mb-5">
            {kind === "product" ? (
              <Row
                label={t("upload.addBrands")}
                hint={t("upload.addBrandsHint")}
                htmlFor="upload-brands"
              >
                <Switch
                  id="upload-brands"
                  checked={options.addBrands}
                  disabled={saving}
                  onCheckedChange={(addBrands) => void check(sheet, { ...options, addBrands })}
                />
              </Row>
            ) : (
              <div className="px-4 py-4 lg:px-5">
                <Field
                  spec={{
                    kind: "pick",
                    name: "assigned_to",
                    label: t("upload.who"),
                    hint: t("upload.whoHint"),
                    options: people,
                    none: t("crm.nobody"),
                  }}
                  value={options.assignedTo ?? ""}
                  disabled={saving}
                  onChange={(value) =>
                    setOptions({
                      ...options,
                      assignedTo: typeof value === "string" && value ? value : null,
                    })
                  }
                />
              </div>
            )}
          </Rows>
        )}
      </Panel>

      {saved?.whole ? null : (
        <Panel
          icon={TableProperties}
          colour="ocean"
          title={t("upload.columns")}
          hint={t("upload.columnsHint")}
        >
          <ColumnPicks
            kind={kind}
            table={sheet.table}
            picks={sheet.picks}
            labels={labels}
            disabled={saving}
            onPick={(picks) => void check({ ...sheet, picks }, options)}
          />
        </Panel>
      )}

      {nameless ? <Note title={t("upload.nameless")}>{t(`upload.${kind}.nameless`)}</Note> : null}
      {checked && checked.shortened > 0 && !saved?.whole ? (
        <Note title={t("upload.shortened", { count: checked.shortened })}>
          {t("upload.shortenedHint")}
        </Note>
      ) : null}

      {work ? (
        <Panel>
          <div role="status" className="flex flex-col gap-3 pt-4">
            <p className="num text-base font-semibold text-ink">
              {t(work.doing === "save" ? "upload.saving" : "upload.looking", {
                done: work.done,
                total: work.total,
              })}
            </p>
            <Progress value={work.done} max={Math.max(1, work.total)} aria-hidden />
          </div>
        </Panel>
      ) : null}

      {checked && !work ? (
        <Outcome
          kind={kind}
          lines={lines}
          done={saved?.whole === true}
          heads={sheet.table[headRow(sheet.table)] ?? []}
          table={sheet.table}
          actions={
            saved?.whole ? (
              <>
                <TakeBackButton id={saved.id} file={sheet.name} kind={kind} onDone={reset} />
                <Button size="md" onClick={reset}>
                  {t("upload.done")}
                </Button>
              </>
            ) : (
              <Button size="md" disabled={ready === 0} onClick={() => void save()}>
                <SaveAll aria-hidden strokeWidth={1.75} />
                {saved ? t("upload.goOn") : t(`upload.${kind}.save`, { count: ready })}
              </Button>
            )
          }
        />
      ) : null}
    </div>
  );
}

/** One line per row of the file, in its order: what it does, or why it cannot. */
function linesOf(checked: Checked, words: ReturnType<typeof useRowWords>): Line[] {
  const asked = new Map(checked.rows.map((row) => [row.n, row]));
  return [
    ...checked.answers.map((answer): Line => {
      const row = asked.get(answer.n);
      return {
        n: answer.n,
        state: answer.state,
        name: answer.name ?? null,
        words:
          answer.state === "bad"
            ? words.refusal(answer, {
                brand: row?.brand,
                category: row?.category,
                area: row?.area,
              })
            : words.news(answer),
      };
    }),
    ...checked.problems.map((problem): Line => ({
      n: problem.n,
      state: "bad",
      name: problem.name,
      words: words.problem(problem),
    })),
  ].toSorted((a, b) => a.n - b.n);
}
