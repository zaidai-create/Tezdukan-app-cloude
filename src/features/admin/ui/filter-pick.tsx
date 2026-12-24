"use client";

import { cn } from "cn";
import { ChevronDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { Option } from "../core/fields";
import { OptionList } from "./option-list";

/** A filter that lives in the address (?brand=…): the pill says what is chosen, X clears it. */
export function FilterPick({
  param,
  label,
  options,
}: {
  param: string;
  label: string;
  options: Option[];
}) {
  const t = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [moving, startTransition] = useTransition();
  const chosen = options.find((option) => option.value === params.get(param));

  const go = (value: string | null) => {
    setOpen(false);
    const query = new URLSearchParams(params.toString());
    if (value) query.set(param, value);
    else query.delete(param);
    query.delete("page");
    const search = query.toString();
    startTransition(() =>
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false }),
    );
  };

  return (
    <span
      className={cn(
        "inline-flex h-12 max-w-full items-center rounded-full transition-colors",
        chosen ? "glass-chip text-primary-strong" : "glass-well text-ink",
        moving && "opacity-60",
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-full min-w-0 items-center gap-1.5 rounded-full ps-4 text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
              chosen ? "pe-1" : "pe-3.5",
            )}
          >
            <span className="max-w-44 truncate">
              {chosen ? (
                <>
                  <span className="sr-only">{label}</span> <bdi>{chosen.label}</bdi>
                </>
              ) : (
                label
              )}
            </span>
            {chosen ? null : (
              <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.75} />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 overflow-hidden p-0">
          <OptionList
            options={options}
            isChosen={(option) => option === chosen?.value}
            onChoose={(option) => go(option === chosen?.value ? null : option)}
          />
        </PopoverContent>
      </Popover>
      {chosen ? (
        <button
          type="button"
          aria-label={`${t("clear")}: ${label}`}
          onClick={() => go(null)}
          className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden className="size-4" strokeWidth={2} />
        </button>
      ) : null}
    </span>
  );
}
