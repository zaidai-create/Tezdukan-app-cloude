"use client";

import { Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useChanges } from "../ui/use-changes";
import { joinLead } from "./actions";

/** "This is them": the dukan or company this lead turned into, when the numbers differ. */
export function JoinButton({
  lead,
  found,
}: {
  lead: string;
  found: { kind: "shop" | "org"; id: string; name: string };
}) {
  const t = useTranslations("admin.crm");
  const { explain } = useChanges();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="soft"
      size="sm"
      loading={pending}
      aria-label={t("joinLabel", { name: found.name })}
      onClick={() => {
        setPending(true);
        void joinLead(lead, { kind: found.kind, id: found.id })
          .catch(() => null)
          .then((answer) => {
            setPending(false);
            if (answer?.ok) toast.success(t("joined", { name: found.name }));
            else toast.error(explain(answer?.error ?? "generic"));
          });
      }}
    >
      <Link2 aria-hidden strokeWidth={1.75} />
      {t("join")}
    </Button>
  );
}
