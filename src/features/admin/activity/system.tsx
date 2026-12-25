import {
  Activity,
  BellRing,
  Bot,
  CalendarClock,
  Database,
  Headset,
  KeyRound,
  type LucideIcon,
  MapPin,
  MessageSquareText,
  Mic,
  RefreshCw,
  Send,
  Smartphone,
  UserRoundX,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatNumber } from "@/lib/format";
import { getAndroidRelease } from "@/lib/platform/contact";
import { Ago } from "../ui/ago";
import { Note } from "../ui/note";
import { Panel, Row, Rows, type TileColour } from "../ui/panel";
import { getHealth, getServices, type JobName, type Service } from "./health";

const jobIcons: Record<JobName, LucideIcon> = {
  "tezdukan-schedule": CalendarClock,
  "tezdukan-push-flush": Send,
  "tezdukan-followups": BellRing,
  "tezdukan-orders": Activity,
  "tezdukan-care": Headset,
};
const jobKeys = {
  "tezdukan-schedule": "planned",
  "tezdukan-push-flush": "messages",
  "tezdukan-followups": "followups",
  "tezdukan-orders": "orders",
  "tezdukan-care": "care",
} as const;
const looks: Record<Service["id"], { icon: LucideIcon; colour: TileColour }> = {
  sms: { icon: MessageSquareText, colour: "green" },
  push: { icon: Smartphone, colour: "amber" },
  assistant: { icon: Bot, colour: "plum" },
  voice: { icon: Mic, colour: "teal" },
  maps: { icon: MapPin, colour: "ocean" },
  google: { icon: KeyRound, colour: "brick" },
  accounts: { icon: UserRoundX, colour: "ocean" },
};
const tones = { on: "success", sandbox: "warning", off: "neutral" } as const;

/** Whether everything behind the app is working, and what still needs a key. */
export async function SystemTab() {
  const [t, health, android] = await Promise.all([
    getTranslations("admin"),
    getHealth(),
    getAndroidRelease(),
  ]);
  const services = getServices();
  const stopped = health.jobs.filter((job) => job.state !== "running");

  return (
    <>
      {stopped.length > 0 ? (
        <Note title={t("activity.system.stoppedTitle")}>{t("activity.system.stoppedHint")}</Note>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Panel
          icon={Database}
          colour="green"
          title={t("activity.system.inside")}
          hint={t("activity.system.insideHint")}
          flush
        >
          <Rows>
            <Row
              icon={Database}
              colour="green"
              label={t("activity.system.database")}
              hint={t("activity.system.answered", { ms: health.answered })}
            >
              <StatusBadge tone="success">{t("activity.system.running")}</StatusBadge>
            </Row>
            {health.jobs.map((job) => (
              <Row
                key={job.name}
                icon={jobIcons[job.name]}
                colour="amber"
                label={t(`activity.system.jobs.${jobKeys[job.name]}`)}
                hint={
                  job.last ? (
                    <>
                      {t("activity.system.lastRun")} <Ago value={job.last} />
                    </>
                  ) : (
                    t("activity.system.neverRun")
                  )
                }
              >
                <StatusBadge tone={job.state === "running" ? "success" : "danger"}>
                  {t(`activity.system.${job.state}`)}
                </StatusBadge>
              </Row>
            ))}
            <Row
              icon={CalendarClock}
              colour="brick"
              label={t("activity.system.failedPlans")}
              hint={t("activity.system.lastWeek")}
            >
              {health.schedule_failed > 0 ? (
                <Link
                  href="/admin/activity?tab=schedule"
                  className="num rounded-sm text-base font-semibold text-danger-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {formatNumber(health.schedule_failed)}
                </Link>
              ) : (
                <span className="num text-base font-semibold text-ink">{formatNumber(0)}</span>
              )}
            </Row>
            <Row
              icon={Smartphone}
              colour="teal"
              label={t("activity.system.phones")}
              hint={t("activity.system.phonesHint")}
            >
              <span className="num text-base font-semibold text-ink">
                {formatNumber(health.phones_reachable)}
              </span>
            </Row>
            <Row
              icon={RefreshCw}
              colour="plum"
              label={t("activity.system.android")}
              hint={t("activity.system.androidHint")}
            >
              <Link
                href="/admin/control#android"
                className="num rounded-sm text-base font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                <bdi dir="ltr">
                  {android.name} ({android.code})
                </bdi>
              </Link>
            </Row>
          </Rows>
        </Panel>
        <Panel
          icon={KeyRound}
          colour="ocean"
          title={t("activity.system.outside")}
          hint={t("activity.system.outsideHint")}
          flush
        >
          <Rows>
            {services.map((service) => (
              <Row
                key={service.id}
                icon={looks[service.id].icon}
                colour={looks[service.id].colour}
                label={t(`activity.system.services.${service.id}.title`)}
                hint={
                  <>
                    {t(
                      service.state === "on"
                        ? `activity.system.services.${service.id}.on`
                        : `activity.system.services.${service.id}.off`,
                    )}
                    {service.state === "on" || service.needs.length === 0 ? null : (
                      <span className="mt-1 block text-xs">
                        {t("activity.system.needs")}{" "}
                        <bdi dir="ltr" className="font-semibold break-all text-ink">
                          {service.needs.join(", ")}
                        </bdi>
                      </span>
                    )}
                  </>
                }
              >
                <StatusBadge tone={tones[service.state]}>
                  {t(`activity.system.state.${service.state}`)}
                </StatusBadge>
              </Row>
            ))}
          </Rows>
        </Panel>
      </div>
    </>
  );
}
