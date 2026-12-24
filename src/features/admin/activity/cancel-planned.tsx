"use client";

import { useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cancelPlanned } from "../core/changes";

export function CancelPlanned({ id }: { id: string }) {
  const t = useTranslations("admin");
  const [pending, start] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      loading={pending}
      onClick={() =>
        start(async () => {
          const answer = await cancelPlanned(id).catch(() => null);
          if (answer?.ok) toast.success(t("planned.cancelled"));
          else toast.error(t(`errors.${answer?.error ?? "generic"}`));
        })
      }
    >
      {t("planned.cancel")}
    </Button>
  );
}
