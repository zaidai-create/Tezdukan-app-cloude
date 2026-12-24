"use client";

import { CalendarClock } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fromLocalMoment, toLocalMoment } from "../core/fields";

const inHours = (hours: number) =>
  toLocalMoment(new Date(Date.now() + hours * 3_600_000).toISOString());

/** Tonight at midnight, on a Pakistani clock. */
function midnight(): string {
  const tomorrow = inHours(24).slice(0, 10);
  return `${tomorrow}T00:00`;
}

/** "Save for later": pick a time, and the change happens by itself. */
export function LaterButton({
  onPick,
  disabled,
  loading,
}: {
  onPick: (iso: string) => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const t = useTranslations("admin.later");
  const id = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState("");
  const iso = fromLocalMoment(at);

  return (
    <Popover
      modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setAt(midnight());
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="secondary" disabled={disabled} loading={loading}>
          <CalendarClock aria-hidden strokeWidth={1.75} />
          {t("button")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-80 gap-3 p-4">
        <div>
          <label htmlFor={id} className="text-base font-semibold text-ink">
            {t("title")}
          </label>
          <p className="text-sm text-muted">{t("hint")}</p>
        </div>
        <Input
          id={id}
          type="datetime-local"
          value={at}
          min={open ? inHours(0) : undefined}
          onChange={(event) => setAt(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="soft" onClick={() => setAt(inHours(1))}>
            {t("hour")}
          </Button>
          <Button size="sm" variant="soft" onClick={() => setAt(midnight())}>
            {t("midnight")}
          </Button>
        </div>
        <Button
          disabled={!iso}
          onClick={() => {
            if (!iso) return;
            setOpen(false);
            onPick(iso);
          }}
        >
          {t("save")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
