"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { Change } from "../core/types";
import { useChanges } from "../ui/use-changes";
import { removeFromCatalog } from "./actions";
import type { Alias } from "./data";

export type AliasTarget =
  { master_product_id: string } | { brand_id: string } | { category_id: string };

/** Urdu letters mean Urdu; anything else is how people type it on a phone keyboard. */
const languageOf = (text: string) => (/[؀-ۿ]/.test(text) ? "ur" : "ur-Latn");

const adding = (target: AliasTarget, alias: string): Change => ({
  kind: "entity",
  target: { entity: "alias", id: null },
  patch: { ...target, alias, language: languageOf(alias), kind: "spelling" },
});

/** The words people say or type for a thing, so search and Tez still find it. */
export function AliasEditor({ target, aliases }: { target: AliasTarget; aliases: Alias[] }) {
  const t = useTranslations("admin");
  const id = useId();
  const { run, pending, explain } = useChanges();
  const [text, setText] = useState("");
  const [leaving, setLeaving] = useState<string | null>(null);

  const add = async () => {
    const known = new Set(aliases.map((item) => item.alias.toLowerCase()));
    const words = [...new Set(text.split(/[,،\n]/).map((word) => word.trim().slice(0, 80)))].filter(
      (word) => word !== "" && !known.has(word.toLowerCase()),
    );
    if (words.length === 0) return setText("");
    const answer = await run(
      words.map((word) => adding(target, word)),
      t("saved.added"),
    );
    if (answer.ok) setText("");
  };

  const remove = async (item: Alias) => {
    setLeaving(item.id);
    const answer = await removeFromCatalog("product_aliases", item.id).catch(() => null);
    setLeaving(null);
    if (!answer?.ok) {
      toast.error(explain(answer?.error ?? "generic"));
      return;
    }
    toast.success(t("names.removed", { name: item.alias }), {
      duration: 8000,
      action: {
        label: t("saved.undo"),
        onClick: () => void run([adding(target, item.alias)], t("saved.undone")),
      },
    });
  };

  return (
    <div className="grid grid-cols-1 gap-4">
      {aliases.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {aliases.map((item) => (
            <li
              key={item.id}
              className="inline-flex h-11 items-center gap-0.5 rounded-full border border-border bg-surface ps-4 text-base font-semibold text-ink data-leaving:opacity-40"
              data-leaving={leaving === item.id || undefined}
            >
              <bdi>{item.alias}</bdi>
              <button
                type="button"
                aria-label={t("names.remove", { name: item.alias })}
                disabled={pending || leaving !== null}
                onClick={() => void remove(item)}
                className="flex size-10 items-center justify-center rounded-full text-muted outline-none hover:text-danger-ink focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden className="size-4" strokeWidth={2} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-base text-muted">{t("names.empty")}</p>
      )}
      <form
        className="grid grid-cols-1 gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {t("names.more")}
        </label>
        <div className="flex gap-2">
          <Input
            id={id}
            dir="auto"
            value={text}
            maxLength={300}
            placeholder={t("names.placeholder")}
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" loading={pending} disabled={text.trim() === ""}>
            <Plus aria-hidden strokeWidth={1.75} />
            {t("form.add")}
          </Button>
        </div>
        <p className="text-sm text-muted">{t("names.comma")}</p>
      </form>
    </div>
  );
}

/** The same in a side sheet, for lists: the button says how many there are. */
export function AliasButton({
  name,
  target,
  aliases,
}: {
  name: string;
  target: AliasTarget;
  aliases: Alias[];
}) {
  const t = useTranslations("admin.names");
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 768px)");
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="relative z-10 px-2.5"
        aria-label={t("openFor", { name, count: String(aliases.length) })}
        onClick={() => setOpen(true)}
      >
        {aliases.length > 0 ? t("count", { count: aliases.length }) : t("none")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          data-admin-sheet=""
          side={wide ? "end" : "bottom"}
          showCloseButton
          aria-describedby={undefined}
          className="md:max-w-lg"
        >
          <SheetHeader>
            <SheetTitle>
              <bdi>{name}</bdi>
            </SheetTitle>
            <p className="text-sm text-muted">{t("hint")}</p>
          </SheetHeader>
          <SheetBody>
            <AliasEditor target={target} aliases={aliases} />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </>
  );
}
