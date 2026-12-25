import { cn } from "cn";
import { getDescriber } from "../core/describe";
import { formatRs } from "@/lib/money";
import type { T } from "../shops/fields";
import { Ago } from "../ui/ago";
import { DropNote } from "./drop-note";
import { noteIcons } from "./looks";
import {
  leadSources,
  leadStages,
  lostReasons,
  type NoteLine,
  type Outcome,
  taskKinds,
} from "./schemas";
import { taskTitle } from "./task-title";

/** Keeps a name's or a code's own direction inside a sentence. */
const own = (text: string) => `\u2068${text}\u2069`;
const known = <const List extends readonly string[]>(list: List, value: unknown) =>
  list.find((item): item is List[number] => item === value);

/** What happened by itself, in words: moved to another stage, a coupon given. */
function systemWords(t: T, { event, data }: NoteLine): { title: string; more: string | null } {
  if (event === "made") {
    const source = known(leadSources, data?.source);
    return {
      title: t("crm.story.made"),
      more: source ? t(`options.source.${source}`) : null,
    };
  }
  if (event === "stage") {
    const [from, to] = [known(leadStages, data?.from), known(leadStages, data?.to)];
    const reason = known(lostReasons, data?.lost_reason);
    const why = typeof data?.why === "string" ? own(data.why) : null;
    return {
      title: t("crm.story.stage", {
        from: from ? t(`options.stage.${from}`) : "–",
        to: to ? t(`options.stage.${to}`) : "–",
      }),
      more: reason ? t(`options.lost_reason.${reason}`) : why,
    };
  }
  if (event === "coupon") {
    const paisa = typeof data?.amount_paisa === "number" ? data.amount_paisa : 0;
    return {
      title: t("crm.story.coupon", {
        amount: own(formatRs(paisa)),
        code: own(String(data?.code ?? "")),
      }),
      more: typeof data?.why === "string" ? own(data.why) : null,
    };
  }
  if (event === "dues_reminder") {
    const paisa = typeof data?.balance_paisa === "number" ? data.balance_paisa : 0;
    return { title: t("crm.story.dues", { amount: own(formatRs(paisa)) }), more: null };
  }
  return {
    title: t(event === "forgotten" ? "crm.story.forgotten" : "crm.story.other"),
    more: null,
  };
}

const outcomeTone: Record<Outcome, string> = {
  reached: "bg-primary-soft text-primary-strong",
  interested: "bg-primary-soft text-primary-strong",
  call_back: "bg-awning-soft text-awning-ink",
  no_answer: "bg-awning-soft text-awning-ink",
  not_interested: "bg-danger-soft text-danger-ink",
};

/** Everything that was done and what came of it, newest first, along one line. */
export async function Timeline({ notes }: { notes: NoteLine[] }) {
  const { t } = await getDescriber();
  return (
    <ol className="flex flex-col">
      {notes.map((note, index) => {
        const Icon = noteIcons[note.kind];
        const quiet = note.kind === "system";
        const system = quiet ? systemWords(t, note) : null;
        const kind = known(taskKinds, note.data?.kind) ?? "other";
        const title =
          system?.title ??
          (note.kind === "done"
            ? taskTitle(t, { rule: note.event, title: note.body ?? "", data: note.data })
            : t(`crm.touches.${note.kind as "note"}`));
        const body = system ? system.more : note.kind === "done" ? null : note.body;
        return (
          <li key={note.id} className="relative flex gap-3.5 pb-5 last:pb-0">
            {index < notes.length - 1 ? (
              <span
                aria-hidden
                className="absolute start-[17px] top-10 bottom-1 w-px bg-glass-line"
              />
            ) : null}
            <span
              aria-hidden
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-full [&_svg]:size-[18px]",
                quiet ? "glass-well text-muted" : "glass-chip text-primary-strong",
              )}
            >
              <Icon strokeWidth={1.75} />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span
                  dir="auto"
                  className={cn(
                    "match-parent text-base text-pretty",
                    quiet ? "text-muted" : "font-semibold text-ink",
                  )}
                >
                  {title}
                </span>
                {note.outcome ? (
                  <span
                    className={cn(
                      "rounded-full px-2.5 text-xs leading-6 font-semibold",
                      outcomeTone[note.outcome],
                    )}
                  >
                    {t(`crm.outcomes.${note.outcome}`)}
                  </span>
                ) : null}
              </p>
              {body ? (
                <p
                  dir="auto"
                  className="mt-0.5 match-parent text-base text-pretty whitespace-pre-line text-ink"
                >
                  {body}
                </p>
              ) : null}
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted">
                {note.kind === "done" ? (
                  <>
                    <span>{t(`crm.finished.${kind}`)}</span>
                    <span aria-hidden>·</span>
                  </>
                ) : null}
                {note.by ? <bdi>{note.by.name}</bdi> : <span>{t("log.system")}</span>}
                <span aria-hidden>·</span>
                <Ago value={note.at} />
              </p>
            </div>
            {note.mine ? <DropNote id={note.id} /> : null}
          </li>
        );
      })}
    </ol>
  );
}
