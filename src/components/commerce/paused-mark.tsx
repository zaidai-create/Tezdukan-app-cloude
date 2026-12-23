import { useTranslations } from "next-intl";

/** "Paused", with why, on an area the team has stopped delivering to for now. */
export function PausedMark({ reason }: { reason: string | null }) {
  const t = useTranslations("platform");
  return (
    <span className="rounded-full bg-awning-soft px-2 py-0.5 text-xs font-semibold text-awning-ink">
      {reason ?? t("areaPaused")}
    </span>
  );
}
