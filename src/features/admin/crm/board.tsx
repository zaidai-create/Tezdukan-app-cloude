"use client";

import { cn } from "cn";
import {
  ArrowRightLeft,
  CalendarClock,
  MessageSquareShare,
  Phone,
  UserRound,
  UserRoundX,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { localName } from "@/features/ordering/labels";
import { Link } from "@/i18n/navigation";
import { telHref, whatsappHref } from "@/lib/contact";
import { formatDate, formatNumber } from "@/lib/format";
import { formatRs } from "@/lib/money";
import { daysUntil, dueState } from "./due";
import { kindIcons } from "./looks";
import { StageMenu, useMoveLead } from "./move-lead";
import { isHandStage, type Lead, type Leads, type LeadStage } from "./schemas";
import { StageBar } from "./stage-bar";
import { taskTitle } from "./task-title";

type Move = { id: string; to: LeadStage };

/**
 * The pipeline as a board: a column for each stage, a card for each dukan on its way. Drag a card
 * with a mouse, or use its "Move" button; on a phone the columns are swiped through.
 */
export function Board({
  leads,
  now,
  seeAll,
}: {
  leads: Leads;
  /** When the page was read, so late is late on the server and in the browser alike. */
  now: number;
  /** The list of one stage, for a column with more cards than fit. */
  seeAll: Record<LeadStage, string>;
}) {
  const t = useTranslations("admin");
  const [, startMove] = useTransition();
  const [rows, moveCard] = useOptimistic(leads.rows, (current, { id, to }: Move) => {
    const card = current.find((lead) => lead.id === id);
    if (!card) return current;
    return [
      { ...card, stage: to, stage_since: new Date(now).toISOString() },
      ...current.filter((lead) => lead.id !== id),
    ];
  });
  const [dragged, setDragged] = useState<{ id: string; from: LeadStage } | null>(null);
  const [over, setOver] = useState<LeadStage | null>(null);
  const moving = useRef<string | null>(null);
  const { move, dialog } = useMoveLead(
    useCallback(
      (work, to) => {
        const id = moving.current;
        startMove(async () => {
          if (id) moveCard({ id, to });
          await work();
        });
      },
      [moveCard],
    ),
  );
  const start = (lead: Lead, to: LeadStage) => {
    if (lead.stage === to) return;
    if (!isHandStage(to)) {
      toast.info(t(to === "live" ? "crm.liveByItself" : "crm.registeredByItself"));
      return;
    }
    moving.current = lead.id;
    move(lead, to);
  };

  const scroller = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<readonly LeadStage[]>([]);
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const visible = new Set<LeadStage>();
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const stage = (entry.target as HTMLElement).dataset.stage as LeadStage;
          if (entry.intersectionRatio > 0.6) visible.add(stage);
          else visible.delete(stage);
        }
        setSeen([...visible]);
      },
      { root, threshold: [0, 0.6, 1] },
    );
    for (const column of root.querySelectorAll("[data-stage]")) watcher.observe(column);
    return () => watcher.disconnect();
  }, []);

  const goTo = (stage: LeadStage) =>
    scroller.current
      ?.querySelector(`[data-stage="${stage}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });

  const shift = (stage: LeadStage) => {
    // The count follows a card at once, before the page has read the new numbers.
    const [was, is] = [leads.rows, rows].map(
      (list) => list.filter((lead) => lead.stage === stage).length,
    );
    return (is ?? 0) - (was ?? 0);
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StageBar
        stages={leads.stages.map((item) => ({ ...item, count: item.count + shift(item.stage) }))}
        marked={seen}
        onPick={goTo}
      />
      <div
        ref={scroller}
        className="-mx-3 flex snap-x snap-mandatory scroll-px-3 gap-3 overflow-x-auto px-3 pb-3 sm:-mx-4 sm:scroll-px-4 sm:px-4 lg:-mx-6 lg:snap-none lg:scroll-px-6 lg:px-6"
      >
        {leads.stages.map(({ stage, count }) => {
          const cards = rows.filter((lead) => lead.stage === stage);
          const allowed = dragged !== null && dragged.from !== stage;
          return (
            <section
              key={stage}
              data-stage={stage}
              aria-label={t(`options.stage.${stage}`)}
              onDragOver={(event) => {
                if (!allowed) return;
                event.preventDefault();
                setOver(stage);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setOver((current) => (current === stage ? null : current));
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                const lead = rows.find((item) => item.id === dragged?.id);
                setOver(null);
                setDragged(null);
                if (lead) start(lead, stage);
              }}
              className={cn(
                "flex w-[84vw] max-w-80 shrink-0 snap-start flex-col gap-2 rounded-xl p-1.5 transition-colors duration-150 lg:w-72",
                over === stage &&
                  (isHandStage(stage)
                    ? "bg-primary-soft/60 ring-2 ring-primary"
                    : "bg-glass-well ring-1 ring-glass-line"),
              )}
            >
              <h2 className="flex items-baseline gap-2 px-1.5 pt-1 text-base font-semibold text-ink">
                {t(`options.stage.${stage}`)}
                <span className="num text-sm font-normal text-muted">
                  {formatNumber(count + shift(stage))}
                </span>
              </h2>
              {stage === "registered" || stage === "live" || stage === "lost" ? (
                <p className="px-1.5 text-sm text-pretty text-muted">
                  {t(`crm.columnHints.${stage}`)}
                </p>
              ) : null}
              {cards.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border-strong/40 px-4 py-6 text-center text-sm text-muted">
                  {t(stage === "new" ? "crm.emptyNew" : "crm.emptyStage")}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {cards.map((lead) => (
                    <LeadCard
                      key={lead.id}
                      lead={lead}
                      now={now}
                      held={dragged?.id === lead.id}
                      onHold={(held) => setDragged(held ? { id: lead.id, from: stage } : null)}
                      onMove={(to) => start(lead, to)}
                    />
                  ))}
                </ul>
              )}
              {count > cards.length ? (
                <Link
                  href={seeAll[stage]}
                  className="flex min-h-11 items-center justify-center rounded-lg text-sm font-semibold text-primary-strong outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t("crm.seeAll", { count })}
                </Link>
              ) : null}
            </section>
          );
        })}
      </div>
      {dialog}
    </div>
  );
}

function LeadCard({
  lead,
  now,
  held,
  onHold,
  onMove,
}: {
  lead: Lead;
  now: number;
  held: boolean;
  onHold: (held: boolean) => void;
  onMove: (to: LeadStage) => void;
}) {
  const t = useTranslations("admin");
  const locale = useLocale();
  const Kind = kindIcons[lead.kind];
  const area = lead.area ? localName({ name: lead.area, name_ur: lead.area_ur }, locale) : null;
  const tel = telHref(lead.phone);
  const chat = whatsappHref(lead.whatsapp ?? lead.phone);
  const since = -daysUntil(lead.stage_since, now);
  const late = lead.next !== null && dueState(lead.next.due_at, now) === "late";
  const small =
    "flex size-10 items-center justify-center rounded-full text-primary-strong outline-none transition-colors hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-[18px]";

  return (
    <li
      draggable={isHandStage(lead.stage)}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", lead.name);
        onHold(true);
      }}
      onDragEnd={() => onHold(false)}
      className={cn(
        "glass-panel relative flex flex-col gap-2 rounded-lg p-3.5 transition-[opacity,box-shadow] duration-150 has-[a[data-card]:hover]:shadow-raised",
        isHandStage(lead.stage) && "lg:cursor-grab lg:active:cursor-grabbing",
        held && "opacity-40",
      )}
    >
      <Link
        href={`/admin/crm/${lead.id}`}
        draggable={false}
        data-card=""
        className="flex min-w-0 items-start gap-2 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        <Kind
          aria-label={t(`options.kind.${lead.kind}`)}
          className="mt-0.5 size-[18px] shrink-0 text-muted"
          strokeWidth={1.75}
        />
        <span className="min-w-0 flex-1">
          <span dir="auto" className="line-clamp-2 match-parent text-base font-semibold text-ink">
            {lead.name}
          </span>
          <span className="flex min-w-0 text-sm text-muted">
            {area ? (
              <span dir="auto" className="max-w-full shrink-0 truncate">
                {area}
              </span>
            ) : null}
            {area && lead.contact_name ? <span className="shrink-0 px-1">·</span> : null}
            {lead.contact_name ? (
              <span dir="auto" className="min-w-0 truncate">
                {lead.contact_name}
              </span>
            ) : null}
          </span>
        </span>
      </Link>
      <p className="num flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate font-semibold text-ink">
          {lead.orders_30d !== null
            ? t("crm.sells", { count: lead.orders_30d })
            : lead.expected_monthly_paisa
              ? t("crm.aMonth", { amount: formatRs(lead.expected_monthly_paisa) })
              : null}
        </span>
        <span className="shrink-0 text-muted">
          {since > 0 ? t("crm.hereDays", { days: since }) : t("crm.hereToday")}
        </span>
      </p>
      {lead.stage === "lost" && lead.lost_reason ? (
        <p className="text-sm text-danger-ink">{t(`options.lost_reason.${lead.lost_reason}`)}</p>
      ) : null}
      {lead.next ? (
        <p
          className={cn(
            "flex min-w-0 items-center gap-1.5 text-sm",
            late ? "font-semibold text-danger-ink" : "text-muted",
          )}
        >
          <CalendarClock aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          <span className="num shrink-0">
            {late
              ? t("crm.tasks.late", { days: -daysUntil(lead.next.due_at, now) })
              : daysUntil(lead.next.due_at, now) === 0
                ? t("crm.tasks.today")
                : formatDate(lead.next.due_at)}
          </span>
          <span dir="auto" className="min-w-0 truncate font-normal">
            {taskTitle(t, lead.next)}
          </span>
        </p>
      ) : isHandStage(lead.stage) && lead.stage !== "lost" ? (
        <p className="flex items-center gap-1.5 text-sm text-awning-ink">
          <CalendarClock aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          {t("crm.noNext")}
        </p>
      ) : null}
      {lead.tags.length > 0 ? (
        <p className="flex flex-wrap gap-1.5">
          {lead.tags.slice(0, 3).map((tag) => (
            <bdi
              key={tag}
              className="max-w-full truncate rounded-full bg-glass-well px-2.5 text-xs leading-6 font-semibold text-ink"
            >
              {tag}
            </bdi>
          ))}
          {lead.tags.length > 3 ? (
            <span className="num text-xs leading-6 text-muted">+{lead.tags.length - 3}</span>
          ) : null}
        </p>
      ) : null}
      <div className="relative z-10 -mx-2 -mb-2 flex items-center border-t border-glass-line ps-2 pt-1">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-muted">
          {lead.assigned ? (
            <UserRound aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          ) : (
            <UserRoundX aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          )}
          <span dir="auto" className="truncate">
            {lead.assigned?.name ?? t("crm.nobody")}
          </span>
        </span>
        {tel ? (
          <a href={tel} aria-label={`${t("list.call")}: ${lead.name}`} className={small}>
            <Phone aria-hidden strokeWidth={1.75} />
          </a>
        ) : null}
        {chat ? (
          <a
            href={chat}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${t("list.whatsapp")}: ${lead.name}`}
            className={small}
          >
            <MessageSquareShare aria-hidden strokeWidth={1.75} />
          </a>
        ) : null}
        {isHandStage(lead.stage) ? (
          <StageMenu stage={lead.stage} onMove={onMove}>
            <button
              type="button"
              aria-label={t("crm.moveLabel", { name: lead.name })}
              className={small}
            >
              <ArrowRightLeft aria-hidden strokeWidth={1.75} />
            </button>
          </StageMenu>
        ) : null}
      </div>
    </li>
  );
}
