"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Boxes,
  Handshake,
  type LucideIcon,
  MapPin,
  Moon,
  ShoppingBag,
  SlidersHorizontal,
  Zap,
  Store,
  SunMedium,
  Tag,
  UserRound,
  Warehouse,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useDeferredValue, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { useMunshi } from "@/components/munshi/munshi-store";
import { Kbd } from "@/components/ui/kbd";
import { saveThemeAction } from "@/features/auth/actions";
import { useRouter } from "@/i18n/navigation";
import { useTheme } from "@/lib/theme/use-theme";
import { fit } from "@/lib/match";
import { findAnything } from "./find";
import { adminJumps } from "./jumps";
import { type AdminNavItem, navWord } from "./nav";
import { adminIcons } from "./nav-icons";
import type { FoundItem } from "./schemas";

const foundIcon: Record<FoundItem["kind"], LucideIcon> = {
  shop: Store,
  org: Warehouse,
  person: UserRound,
  customer_order: ShoppingBag,
  order: ShoppingBag,
  product: Boxes,
  brand: Tag,
  area: MapPin,
  lead: Handshake,
};

const foundHref: Record<FoundItem["kind"], (item: FoundItem) => string> = {
  shop: (item) => `/admin/shops/${item.id}`,
  org: (item) => `/admin/distributors/${item.id}`,
  person: (item) => `/admin/users/${item.id}`,
  customer_order: (item) => `/admin/orders/customer/${item.id}`,
  order: (item) => `/admin/orders/b2b/${item.id}`,
  product: (item) => `/admin/catalog/${item.id}`,
  brand: (item) => `/admin/catalog?tab=brands&q=${encodeURIComponent(item.title)}`,
  area: (item) => `/admin/delivery?area=${item.id}`,
  lead: (item) => `/admin/crm/${item.id}`,
};

const foundValue = (item: FoundItem) => `found-${item.kind}-${item.id}`;

/**
 * Ctrl+K: any page, any single setting, any dukan, person, order, product or area, or a
 * question for Tez. Records come from the database as you type; the rest is matched here.
 */
function AdminPalette({
  items,
  desks,
  open,
  onOpenChange,
}: {
  items: AdminNavItem[];
  desks: readonly string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const openMunshi = useMunshi((state) => state.openMunshi);
  const { resolved, setPreference } = useTheme();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  const wanted = useDeferredValue(query.trim());
  const found = useQuery({
    queryKey: ["admin-find", wanted],
    queryFn: () => findAnything(wanted),
    enabled: open && wanted.length >= 2,
    placeholderData: keepPreviousData,
  });

  // Records arrive a moment after the typing: the first one is then what Enter opens.
  const results = wanted.length >= 2 ? (found.data ?? []) : [];
  const first = results[0] ? foundValue(results[0]) : "";
  const [firstSeen, setFirstSeen] = useState("");
  if (first !== firstSeen) {
    setFirstSeen(first);
    if (first) setPicked(first);
  }

  const typed = query.trim() !== "";
  const hit = (text: string) => fit(query, text) > 0;
  const pages = items.filter((item) =>
    hit(`${t(`admin.nav.items.${navWord(item.id, items)}`)} ${item.id}`),
  );
  const jumps = adminJumps.filter(
    (jump) =>
      typed &&
      (jump.desk === null || desks.includes(jump.desk)) &&
      hit(`${t(`admin.jumps.${jump.id}.label`)} ${t(`admin.jumps.${jump.id}.words`)}`),
  );
  const theme = typed && hit(`${t("settings.darkMode")} ${t("settings.lightMode")} dark light`);

  const run = (fn: () => void) => {
    onOpenChange(false);
    setQuery("");
    fn();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("command.title")}
      description={t("admin.shell.search")}
      command={{ shouldFilter: false, value: picked, onValueChange: setPicked }}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={t("admin.shell.search")}
        endSlot={<Kbd>Esc</Kbd>}
      />
      <CommandList>
        <CommandEmpty>{found.isFetching ? t("common.loading") : t("command.empty")}</CommandEmpty>
        {results.length > 0 ? (
          <CommandGroup heading={t("admin.shell.found")}>
            {results.map((item) => {
              const Icon = foundIcon[item.kind];
              return (
                <CommandItem
                  key={foundValue(item)}
                  value={foundValue(item)}
                  onSelect={() => run(() => router.push(foundHref[item.kind](item)))}
                >
                  <Icon aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate match-parent">
                      {item.title}
                    </span>
                    {item.subtitle ? (
                      <span
                        dir="auto"
                        className="num block truncate match-parent text-xs font-normal text-muted"
                      >
                        {item.subtitle}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-xs font-normal text-muted">
                    {t(`admin.shell.kinds.${item.kind}`)}
                  </span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        ) : null}
        {pages.length > 0 ? (
          <CommandGroup heading={t("command.goTo")}>
            {pages.map((item) => {
              const Icon = adminIcons[item.id];
              return (
                <CommandItem
                  key={item.id}
                  value={`page-${item.id}`}
                  onSelect={() => run(() => router.push(item.href))}
                >
                  <Icon aria-hidden />
                  {t(`admin.nav.items.${navWord(item.id, items)}`)}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ) : null}
        {jumps.length > 0 || theme ? (
          <CommandGroup heading={t("common.settings")}>
            {jumps.map((jump) => (
              <CommandItem
                key={jump.id}
                value={`jump-${jump.id}`}
                onSelect={() => run(() => router.push(jump.href))}
              >
                <SlidersHorizontal aria-hidden />
                {t(`admin.jumps.${jump.id}.label`)}
              </CommandItem>
            ))}
            {theme ? (
              <CommandItem
                value="theme"
                onSelect={() =>
                  run(() => {
                    const next = resolved === "dark" ? "light" : "dark";
                    setPreference(next);
                    void saveThemeAction(next);
                  })
                }
              >
                {resolved === "dark" ? <SunMedium aria-hidden /> : <Moon aria-hidden />}
                {resolved === "dark" ? t("settings.lightMode") : t("settings.darkMode")}
              </CommandItem>
            ) : null}
          </CommandGroup>
        ) : null}
        {query.trim().length > 1 ? (
          <CommandGroup heading={t("nav.munshi")}>
            <CommandItem
              value="ask-tez"
              onSelect={() => run(() => openMunshi({ draft: query.trim() }))}
            >
              <Zap aria-hidden className="text-primary-strong" />
              <span className="truncate">{t("command.askMunshi", { query: query.trim() })}</span>
              <CommandShortcut>↵</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}

export { AdminPalette };
