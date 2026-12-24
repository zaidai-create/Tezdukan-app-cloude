"use client";

import { Hand } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import { useChanges } from "../ui/use-changes";

/** "I take this one": the chat is mine from now on, and it opens. */
export function TakeButton({
  id,
  me,
  open,
  className,
}: {
  /** The question (case) to take, not the chat. */
  id: string;
  me: string;
  /** The chat to open once it is mine. */
  open?: string;
  className?: string;
}) {
  const t = useTranslations("admin.support");
  const router = useRouter();
  const { run, pending } = useChanges();
  return (
    <Button
      size="sm"
      variant="soft"
      loading={pending}
      className={className}
      onClick={async () => {
        const answer = await run(
          [{ kind: "entity", target: { entity: "case", id }, patch: { assigned_to: me } }],
          t("taken"),
        );
        if (answer.ok && open) router.push(open);
      }}
    >
      <Hand aria-hidden strokeWidth={1.75} />
      {t("take")}
    </Button>
  );
}
