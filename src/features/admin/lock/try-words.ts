"use client";

import { useTranslations } from "next-intl";
import type { LockAnswer } from "./state";

const known = ["wrong_password", "wrong_pin", "wrong_code", "weak_pin", "same_pin"] as const;

/** What to say after a try that did not work: "Wrong PIN. 3 tries left." */
export function useTryWords(): (answer: LockAnswer | null) => string {
  const t = useTranslations("admin.lock");
  return (answer) => {
    if (answer?.error === "too_many") return t("tooManyTitle");
    const what = known.find((item) => item === answer?.error);
    if (!answer || !what) return t("errors.generic");
    return typeof answer.left === "number"
      ? `${t(`errors.${what}`)} ${t("left", { count: answer.left })}`
      : t(`errors.${what}`);
  };
}
