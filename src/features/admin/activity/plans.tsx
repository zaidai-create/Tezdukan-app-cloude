import { CalendarClock, History } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/format";
import { getDescriber } from "../core/describe";
import { adminErrorKey } from "../core/types";
import { NothingHere } from "../ui/list";
import { Panel, Row, Rows } from "../ui/panel";
import { CancelPlanned } from "./cancel-planned";
import { plannedTitle } from "./name";
import { getPlanned, type Planned } from "./schedule";

const tones = { done: "success", failed: "danger", cancelled: "neutral" } as const;

/** Changes set to happen by themselves: those to come, and what became of the others. */
export async function PlansTab() {
  const [t, planned] = await Promise.all([getTranslations("admin"), getPlanned()]);
  const waiting = planned.filter((plan) => plan.status === "waiting");
  const past = planned.filter((plan) => plan.status !== "waiting");
  if (planned.length === 0) {
    return (
      <div className="glass-panel rounded-xl">
        <NothingHere
          icon={CalendarClock}
          title={t("activity.plans.none")}
          hint={t("activity.plans.noneHint")}
        />
      </div>
    );
  }
  return (
    <>
      {waiting.length > 0 ? (
        <Panel icon={CalendarClock} colour="amber" title={t("activity.plans.next")} flush>
          <Plans plans={waiting} />
        </Panel>
      ) : null}
      {past.length > 0 ? (
        <Panel
          icon={History}
          colour="teal"
          title={t("activity.plans.past")}
          hint={t("activity.plans.pastHint")}
          flush
        >
          <Plans plans={past} />
        </Panel>
      ) : null}
    </>
  );
}

async function Plans({ plans }: { plans: Planned[] }) {
  const { t, sentence } = await getDescriber();
  return (
    <Rows>
      {plans.map((plan) => (
        <Row
          key={plan.id}
          label={plannedTitle(t, plan)}
          hint={
            <>
              {plan.preview ? (
                <span className="block text-ink/80">{sentence(plan.preview)}</span>
              ) : null}
              <span className="num block">
                <bdi dir="ltr">{formatDateTime(plan.ran_at ?? plan.run_at)}</bdi>
                {plan.by_name ? (
                  <>
                    {" · "}
                    <bdi>{plan.by_name}</bdi>
                  </>
                ) : null}
              </span>
              {plan.status === "failed" ? (
                <span className="block text-danger-ink">
                  {t(`errors.${adminErrorKey(plan.error ?? undefined)}`)}
                </span>
              ) : null}
            </>
          }
        >
          {plan.status === "waiting" ? (
            plan.can_cancel ? (
              <CancelPlanned id={plan.id} />
            ) : null
          ) : (
            <StatusBadge tone={tones[plan.status]}>
              {t(`activity.plans.status.${plan.status}`)}
            </StatusBadge>
          )}
        </Row>
      ))}
    </Rows>
  );
}
