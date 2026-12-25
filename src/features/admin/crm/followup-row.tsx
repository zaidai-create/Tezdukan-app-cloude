import { cn } from "cn";
import { MessageSquareShare, Phone } from "lucide-react";
import { localName } from "@/features/ordering/labels";
import { Link } from "@/i18n/navigation";
import { telHref, whatsappHref } from "@/lib/contact";
import type { T } from "../shops/fields";
import { type Colleague, type Followup, leadStages, type SubjectKind } from "./schemas";
import { TaskRow } from "./task-row";

const pages: Record<SubjectKind, string> = {
  lead: "/admin/crm",
  person: "/admin/users",
  shop: "/admin/shops",
  org: "/admin/distributors",
};

const stageOf = (state: string | null) => leadStages.find((stage) => stage === state);

/** One promise, with whom it is about and a way to reach them. */
export function FollowupRow({
  t,
  locale,
  task,
  colleagues,
  now,
}: {
  t: T;
  locale: string;
  task: Followup;
  colleagues: Colleague[];
  now: number;
}) {
  const { about, ...rest } = task;
  if (!about) return null;
  const area = about.area ? localName({ name: about.area, name_ur: about.area_ur }, locale) : "";
  const tel = telHref(about.phone);
  const chat = whatsappHref(about.whatsapp ?? about.phone);
  const button =
    "flex size-10 items-center justify-center rounded-full text-primary-strong outline-none hover:bg-glass-hover focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5";
  return (
    <TaskRow
      task={rest}
      subject={{ kind: about.kind, id: about.id, name: about.name }}
      stage={about.kind === "lead" ? stageOf(about.state) : undefined}
      colleagues={colleagues}
      now={now}
      about={
        <Link
          href={`${pages[about.kind]}/${about.id}`}
          className="flex max-w-full min-w-0 rounded-sm text-sm font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span dir="auto" className="max-w-full shrink-0 truncate">
            {about.name}
          </span>
          {[about.contact, area].map((part, index) =>
            part ? (
              <span
                key={part}
                // The title mostly says whom to call; a phone has no room to say it twice.
                className={cn(
                  "flex min-w-0 font-normal text-muted",
                  index === 0 && area && "max-sm:hidden",
                )}
              >
                <span className="shrink-0 px-1">·</span>
                <span dir="auto" className="min-w-0 truncate">
                  {part}
                </span>
              </span>
            ) : null,
          )}
        </Link>
      }
      contact={
        <span className="flex">
          {tel ? (
            <a href={tel} aria-label={`${t("list.call")}: ${about.name}`} className={button}>
              <Phone aria-hidden strokeWidth={1.75} />
            </a>
          ) : null}
          {chat ? (
            <a
              href={chat}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${t("list.whatsapp")}: ${about.name}`}
              className={button}
            >
              <MessageSquareShare aria-hidden strokeWidth={1.75} />
            </a>
          ) : null}
        </span>
      }
    />
  );
}
