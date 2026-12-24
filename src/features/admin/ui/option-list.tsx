"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { Option } from "../core/fields";
import { bestFirst } from "../core/match";

/** Options with a search box above them. The rows of `lead` stand first until something is typed. */
export function OptionList({
  options,
  isChosen,
  onChoose,
  lead,
}: {
  options: Option[];
  isChosen: (value: string) => boolean;
  onChoose: (value: string) => void;
  lead?: ReactNode;
}) {
  const t = useTranslations("admin.form");
  const [query, setQuery] = useState("");
  return (
    <Command className="max-h-80" shouldFilter={false}>
      <CommandInput placeholder={t("find")} value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>{t("noMatch")}</CommandEmpty>
        <CommandGroup>
          {query.trim() === "" ? lead : null}
          {bestFirst(options, query).map((option) => (
            <CommandItem
              key={option.value}
              value={option.value}
              onSelect={() => onChoose(option.value)}
            >
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block truncate match-parent">
                  {option.label}
                </span>
                {option.hint ? (
                  <span
                    dir="auto"
                    className="block truncate match-parent text-xs font-normal text-muted"
                  >
                    {option.hint}
                  </span>
                ) : null}
              </span>
              {isChosen(option.value) ? (
                <Check aria-hidden className="size-5 text-primary-strong" />
              ) : null}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}
