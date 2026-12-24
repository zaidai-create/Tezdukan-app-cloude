"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { Option } from "../core/fields";

/** cmdk matches on this text; the id keeps two brands with one name apart. */
const searchText = (option: Option) => `${option.label} ${option.hint ?? ""} ${option.value}`;

/** Options with a search box above them. */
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
  return (
    <Command className="max-h-80">
      <CommandInput placeholder={t("find")} />
      <CommandList>
        <CommandEmpty>{t("noMatch")}</CommandEmpty>
        <CommandGroup>
          {lead}
          {options.map((option) => (
            <CommandItem
              key={option.value}
              value={searchText(option)}
              onSelect={() => onChoose(option.value)}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  <bdi>{option.label}</bdi>
                </span>
                {option.hint ? (
                  <span className="block truncate text-xs font-normal text-muted">
                    <bdi>{option.hint}</bdi>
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
