import type { getTranslations } from "next-intl/server";
import { paisaToRupees } from "@/lib/money";
import type { FieldSpec } from "../core/fields";
import type { Terms } from "./fees";

type T = Awaited<ReturnType<typeof getTranslations<"admin">>>;

/** Rupees as they are typed, for the grey hint inside an empty box. */
const typed = (paisa: number | null) => (paisa === null ? undefined : String(paisaToRupees(paisa)));

/** The four boxes of a delivery promise. Empty means what is written in grey. */
export const termFields = (t: T, from: Terms): FieldSpec[] => [
  {
    kind: "rupees",
    name: "delivery_fee_paisa",
    label: t("fields.delivery_fee_paisa"),
    placeholder: typed(from.fee),
    half: true,
  },
  {
    kind: "rupees",
    name: "free_delivery_above_paisa",
    label: t("fields.free_delivery_above_paisa"),
    placeholder: typed(from.freeAbove),
    half: true,
  },
  {
    kind: "rupees",
    name: "min_order_paisa",
    label: t("fields.min_order_paisa"),
    placeholder: typed(from.minOrder),
    half: true,
  },
  {
    kind: "number",
    name: "eta_minutes",
    label: t("fields.eta_minutes"),
    placeholder: from.eta === null ? undefined : String(from.eta),
    suffix: t("units.minutes"),
    min: 5,
    max: 240,
    half: true,
  },
];
