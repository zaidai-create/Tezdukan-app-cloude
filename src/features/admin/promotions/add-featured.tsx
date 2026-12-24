"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Option } from "../core/fields";
import { OptionList } from "../ui/option-list";
import { useChanges } from "../ui/use-changes";

/** Finds a dukan by name and puts it among the ones shown first. */
export function AddFeatured({ options }: { options: Option[] }) {
  const t = useTranslations("admin.promotions");
  const { run, pending } = useChanges();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="md" loading={pending} disabled={options.length === 0}>
          <Plus aria-hidden strokeWidth={1.75} />
          {t("addFeatured")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0">
        <OptionList
          options={options}
          isChosen={() => false}
          onChoose={(id) => {
            setOpen(false);
            void run([
              {
                kind: "entity",
                target: { entity: "featured", id },
                patch: { is_featured: true },
              },
            ]);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
