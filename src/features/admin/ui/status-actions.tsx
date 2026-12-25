import { Check, Pause, Play, X } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ActionButton } from "./action-button";

/**
 * What the team can decide about a dukan or a distributor: yes or no while it waits, pause and
 * start again later. The owner is told each time, with the reason.
 */
export async function StatusActions({
  entity,
  id,
  name,
  status,
  size = "md",
  block = false,
}: {
  entity: "shop" | "org";
  id: string;
  name: string;
  status: string;
  size?: "sm" | "md";
  /** On a card: the buttons share its width. */
  block?: boolean;
}) {
  const t = await getTranslations("admin");
  const to = (next: "approved" | "rejected" | "suspended") => ({
    kind: "status" as const,
    target: { entity, id },
    patch: { status: next },
  });
  const look = { size, className: block ? "flex-1" : undefined };

  if (status === "pending" || status === "rejected") {
    return (
      <>
        {status === "pending" ? (
          <ActionButton
            {...look}
            variant="danger-soft"
            change={to("rejected")}
            ask={{
              title: t("actions.rejectTitle", { name }),
              body: t("actions.rejectBody"),
              confirm: t("actions.confirmReject"),
              danger: true,
            }}
            reason
            reasons={[
              t("actions.reasons.photo"),
              t("actions.reasons.cnic"),
              t("actions.reasons.address"),
              t("actions.reasons.phone"),
            ]}
            done={t("actions.rejected")}
          >
            <X aria-hidden strokeWidth={1.75} />
            {t("actions.reject")}
          </ActionButton>
        ) : null}
        <ActionButton
          {...look}
          variant="primary"
          change={to("approved")}
          done={t("actions.approved")}
        >
          <Check aria-hidden strokeWidth={1.75} />
          {t("actions.approve")}
        </ActionButton>
      </>
    );
  }
  if (status === "suspended") {
    return (
      <ActionButton
        {...look}
        variant="primary"
        change={to("approved")}
        done={t("actions.restarted")}
      >
        <Play aria-hidden strokeWidth={1.75} />
        {t("actions.restart")}
      </ActionButton>
    );
  }
  if (status !== "approved") return null;
  return (
    <ActionButton
      {...look}
      variant="danger-soft"
      change={to("suspended")}
      ask={{
        title: t("actions.pauseTitle", { name }),
        body: t("actions.pauseBody"),
        confirm: t("actions.confirmPause"),
        danger: true,
      }}
      reason
      reasons={[
        t("actions.reasons.late"),
        t("actions.reasons.complaints"),
        t("actions.reasons.dues"),
        t("actions.reasons.asked"),
      ]}
      done={t("actions.paused")}
    >
      <Pause aria-hidden strokeWidth={1.75} />
      {t("actions.pause")}
    </ActionButton>
  );
}
