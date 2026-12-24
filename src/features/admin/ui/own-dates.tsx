"use client";

import { cn } from "cn";
import { CalendarRange } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { usePathname, useRouter } from "@/i18n/navigation";
import { formatDate } from "@/lib/format";
import { dayOf, FIRST_DAY } from "../core/period";

const say = (day: string) => formatDate(`${day}T12:00:00+05:00`);

/** Any two days, for a question the ready-made periods do not answer. */
export function OwnDates({
  from,
  to,
  chosen,
  today,
}: {
  from: string;
  to: string;
  chosen: boolean;
  today: string;
}) {
  const t = useTranslations("admin.period");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState({ from, to });
  const [moving, startTransition] = useTransition();
  const ready = dayOf(picked.from) !== null && dayOf(picked.to) !== null;

  const show = () => {
    const query = new URLSearchParams(params.toString());
    query.set("from", picked.from);
    query.set("to", picked.to);
    query.delete("period");
    query.delete("page");
    setOpen(false);
    startTransition(() => router.replace(`${pathname}?${query}`, { scroll: false }));
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setPicked({ from, to });
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-12 max-w-full items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
            chosen ? "glass-chip text-primary-strong" : "glass-well text-ink",
            moving && "opacity-60",
          )}
        >
          <CalendarRange aria-hidden className="size-[18px] shrink-0" strokeWidth={1.75} />
          {chosen ? <bdi dir="ltr" className="num">{`${say(from)} – ${say(to)}`}</bdi> : t("own")}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-96 max-w-[calc(100vw-1.5rem)] gap-3 p-4">
        <div className="grid grid-cols-2 gap-3">
          {(["from", "to"] as const).map((end) => (
            <div key={end} className="grid grid-cols-1 gap-1.5">
              <label htmlFor={`${id}-${end}`} className="text-sm font-semibold text-ink">
                {t(end)}
              </label>
              <Input
                id={`${id}-${end}`}
                type="date"
                min={FIRST_DAY}
                max={today}
                value={picked[end]}
                className="num px-3"
                onChange={(event) =>
                  setPicked((current) => ({ ...current, [end]: event.target.value }))
                }
              />
            </div>
          ))}
        </div>
        <Button disabled={!ready} onClick={show}>
          {t("show")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
