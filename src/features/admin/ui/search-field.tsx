"use client";

import { cn } from "cn";
import { Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";

/** Search that lives in the address (?q=), so a filtered list can be shared or refreshed. */
export function SearchField({
  label,
  placeholder,
  className,
}: {
  label: string;
  placeholder: string;
  className?: string;
}) {
  const t = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get("q") ?? "");
  const [searching, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const update = (next: string, wait = 300) => {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const query = new URLSearchParams(params.toString());
      if (next.trim()) query.set("q", next.trim());
      else query.delete("q");
      query.delete("page");
      const search = query.toString();
      startTransition(() =>
        router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false }),
      );
    }, wait);
  };

  return (
    <label
      className={cn(
        "glass-well flex h-12 w-full items-center gap-2.5 rounded-full px-4 focus-within:ring-2 focus-within:ring-ring sm:max-w-sm",
        className,
      )}
    >
      <Search
        aria-hidden
        className={cn("size-[18px] shrink-0 text-muted", searching && "animate-pulse")}
        strokeWidth={1.75}
      />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        dir="auto"
        onChange={(event) => update(event.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label={t("clear")}
          onClick={() => update("", 0)}
          className="-me-2 flex size-9 items-center justify-center rounded-full text-muted hover:text-ink"
        >
          <X aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
      ) : null}
    </label>
  );
}
