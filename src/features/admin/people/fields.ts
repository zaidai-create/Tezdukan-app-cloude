import { routing } from "@/i18n/routing";
import type { FieldGroup } from "../core/fields";
import type { T } from "../shops/fields";

/** What the team may change about a person. The number is their sign-in, so it is not here. */
export const personFields = (t: T): FieldGroup[] => [
  {
    fields: [
      { kind: "text", name: "full_name", label: t("fields.full_name"), max: 120, required: true },
      {
        kind: "choice",
        name: "locale",
        label: t("fields.locale"),
        hint: t("users.localeHint"),
        options: routing.locales
          .filter((locale) => locale !== "sd")
          .map((locale) => ({ value: locale, label: t(`options.locale.${locale}`) })),
      },
    ],
  },
];
