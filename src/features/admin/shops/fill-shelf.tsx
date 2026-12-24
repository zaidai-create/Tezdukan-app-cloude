"use client";

import { cn } from "cn";
import { PackagePlus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";
import { ProductImage } from "@/components/commerce/product-image";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { storageUrl } from "@/features/ordering/images";
import { useMediaQuery } from "@/hooks/use-media-query";
import { paisaToRupees, parseRupees } from "@/lib/money";
import type { Option } from "../core/fields";
import { useChanges } from "../ui/use-changes";
import { fillShelf } from "./actions";
import { type Gap, MOST_AT_ONCE } from "./gaps";
import { useGaps } from "./queries";

const ALL = "__all";
const USUAL_STOCK = "10";

type Chosen = { price: string; qty: string };

const box =
  "num h-11 w-full min-w-0 rounded-md border border-border bg-surface px-2.5 text-end text-base font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-danger-ink";

/** Puts products of the master list on a dukan's shelf: tick, check the price, done. */
export function FillShelf({
  shopId,
  name,
  categories,
}: {
  shopId: string;
  name: string;
  categories: Option[];
}) {
  const t = useTranslations("admin");
  const { explain } = useChanges();
  const wide = useMediaQuery("(min-width: 768px)");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const asked = useDeferredValue(query.trim());
  const [category, setCategory] = useState<string | null>(null);
  const [stock, setStock] = useState(USUAL_STOCK);
  const [chosen, setChosen] = useState<Map<string, Chosen>>(new Map());
  const [busy, setBusy] = useState(false);
  const gaps = useGaps(shopId, asked, category, open);
  const rows = useMemo(() => gaps.data?.pages.flatMap((page) => page.rows) ?? [], [gaps.data]);
  const total = gaps.data?.pages[0]?.total ?? 0;

  const pick = (row: Gap): Chosen => ({
    price: row.mrp_paisa === null ? "" : String(paisaToRupees(row.mrp_paisa)),
    qty: "",
  });
  const toggle = (row: Gap, on: boolean) =>
    setChosen((current) => {
      const next = new Map(current);
      if (on) next.set(row.id, pick(row));
      else next.delete(row.id);
      return next;
    });
  const write = (id: string, part: Partial<Chosen>) =>
    setChosen((current) => {
      const now = current.get(id);
      return now ? new Map(current).set(id, { ...now, ...part }) : current;
    });

  const allShown = rows.length > 0 && rows.every((row) => chosen.has(row.id));
  const someShown = rows.some((row) => chosen.has(row.id));
  const priced = (row: Chosen) => parseRupees(row.price) !== null;
  const unpriced = [...chosen.values()].filter((row) => !priced(row)).length;
  const tooMany = chosen.size > MOST_AT_ONCE;

  const save = async () => {
    setBusy(true);
    const answer = await fillShelf({
      shop: shopId,
      items: [...chosen].map(([id, row]) => ({
        id,
        price_paisa: parseRupees(row.price) ?? undefined,
        qty: Number.parseInt(row.qty || stock, 10) || 0,
      })),
    }).catch(() => null);
    setBusy(false);
    if (!answer?.ok) {
      toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    toast.success(t("shelf.filled", { count: answer.added }));
    setChosen(new Map());
    setOpen(false);
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PackagePlus aria-hidden strokeWidth={1.75} />
        {t("shelf.fill")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          className="md:max-w-2xl"
        >
          <SheetHeader>
            <SheetTitle>{t("shelf.fillTitle", { name })}</SheetTitle>
            <SheetDescription>{t("shelf.fillHint")}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-3 border-b border-border px-5 pb-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-md border border-border bg-surface px-3.5 focus-within:ring-2 focus-within:ring-ring">
                <Search aria-hidden className="size-[18px] text-muted" strokeWidth={1.75} />
                <span className="sr-only">{t("catalog.search")}</span>
                <input
                  type="search"
                  dir="auto"
                  value={query}
                  placeholder={t("catalog.search")}
                  onChange={(event) => setQuery(event.target.value)}
                  className="h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted"
                />
              </label>
              <Select
                value={category ?? ALL}
                onValueChange={(value) => setCategory(value === ALL ? null : value)}
              >
                <SelectTrigger aria-label={t("fields.category_id")} className="sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t("shelf.everyCategory")}</SelectItem>
                  {categories.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex min-h-11 items-center gap-3 text-base font-semibold text-ink">
                <Checkbox
                  checked={allShown ? true : someShown ? "indeterminate" : false}
                  disabled={rows.length === 0}
                  onCheckedChange={(on) =>
                    setChosen((current) => {
                      const next = new Map(current);
                      for (const row of rows) {
                        if (on !== true) next.delete(row.id);
                        else if (!next.has(row.id)) next.set(row.id, pick(row));
                      }
                      return next;
                    })
                  }
                />
                {t("shelf.chooseShown", { count: rows.length })}
              </label>
              <label className="flex items-center gap-2.5 text-base text-ink">
                {t("shelf.stockEach")}
                <input
                  inputMode="numeric"
                  value={stock}
                  onChange={(event) => setStock(event.target.value.replace(/\D/g, "").slice(0, 5))}
                  className={cn(box, "w-20")}
                />
              </label>
            </div>
          </div>
          <SheetBody className="p-0">
            {gaps.isPending ? (
              <div aria-hidden className="flex flex-col divide-y divide-border">
                {Array.from({ length: 7 }, (_, index) => (
                  <div key={index} className="flex h-20 items-center gap-3 px-5">
                    <Skeleton className="size-6 rounded-sm" />
                    <Skeleton className="size-12 rounded-md" />
                    <Skeleton className="h-4 w-44 rounded-sm" />
                  </div>
                ))}
              </div>
            ) : gaps.isError ? (
              <div className="flex flex-col items-center gap-4 px-6 py-12 text-center text-base text-muted">
                {t("errors.generic")}
                <Button variant="secondary" onClick={() => void gaps.refetch()}>
                  {t("list.retry")}
                </Button>
              </div>
            ) : rows.length === 0 ? (
              <p className="px-6 py-12 text-center text-base text-muted">
                {asked || category ? t("catalog.empty") : t("shelf.hasAll")}
              </p>
            ) : (
              <ul
                className={cn(
                  "flex flex-col divide-y divide-border transition-opacity",
                  gaps.isPlaceholderData && "opacity-60",
                )}
              >
                {rows.map((row) => {
                  const mine = chosen.get(row.id);
                  return (
                    <li key={row.id} className="px-5 py-2.5">
                      <label className="flex min-h-14 cursor-pointer items-center gap-3">
                        <Checkbox
                          checked={Boolean(mine)}
                          onCheckedChange={(on) => toggle(row, on === true)}
                        />
                        <span className="size-12 shrink-0 overflow-hidden rounded-md">
                          <ProductImage src={storageUrl(row.image_path)} alt="" sizes="48px" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            dir="auto"
                            className="block truncate match-parent text-base font-semibold text-ink"
                          >
                            {row.name}
                          </span>
                          <span
                            dir="auto"
                            className="num block truncate match-parent text-sm text-muted"
                          >
                            {[row.brand, row.pack_size_label, row.category]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {row.image_path ? null : (
                            <span className="block text-sm text-danger-ink">
                              {t("shelf.noPhotoHint")}
                            </span>
                          )}
                        </span>
                        {mine ? null : (
                          <span className="num shrink-0 text-base font-semibold text-muted">
                            {row.mrp_paisa === null
                              ? t("shelf.noPrice")
                              : `${t("form.rs")} ${paisaToRupees(row.mrp_paisa).toLocaleString("en-PK")}`}
                          </span>
                        )}
                      </label>
                      {mine ? (
                        <div className="mt-1 mb-1.5 flex gap-3 ps-[34px]">
                          <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted">
                            <span className="shrink-0">
                              {t("shelf.price")} ({t("form.rs")})
                            </span>
                            <input
                              inputMode="decimal"
                              value={mine.price}
                              aria-invalid={!priced(mine)}
                              onChange={(event) => write(row.id, { price: event.target.value })}
                              className={box}
                            />
                          </label>
                          <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted">
                            <span className="shrink-0">{t("shelf.stock")}</span>
                            <input
                              inputMode="numeric"
                              value={mine.qty}
                              placeholder={stock || "0"}
                              onChange={(event) =>
                                write(row.id, {
                                  qty: event.target.value.replace(/\D/g, "").slice(0, 5),
                                })
                              }
                              className={box}
                            />
                          </label>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {gaps.hasNextPage ? (
              <div className="flex justify-center p-4">
                <Button
                  variant="secondary"
                  loading={gaps.isFetchingNextPage}
                  onClick={() => void gaps.fetchNextPage()}
                >
                  {t("shelf.more", { count: total - rows.length })}
                </Button>
              </div>
            ) : null}
          </SheetBody>
          <div className="pb-safe flex shrink-0 items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3">
            <p
              className={cn(
                "min-w-0 text-sm",
                unpriced > 0 || tooMany ? "text-danger-ink" : "text-muted",
              )}
            >
              {tooMany
                ? t("shelf.tooMany", { most: MOST_AT_ONCE })
                : unpriced > 0
                  ? t("shelf.needPrice", { count: unpriced })
                  : t("shelf.tellHint")}
            </p>
            <Button
              loading={busy}
              disabled={chosen.size === 0 || unpriced > 0 || tooMany}
              onClick={() => void save()}
              className="shrink-0"
            >
              {chosen.size > 0 ? t("shelf.putCount", { count: chosen.size }) : t("shelf.put")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
