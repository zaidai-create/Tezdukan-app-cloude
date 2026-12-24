import type { FieldGroup, FieldSpec, Option } from "../core/fields";
import type { T } from "../shops/fields";
import { type Colleague, leadKinds, leadSources, limitKinds, taskKinds } from "./schemas";

export const colleagueOptions = (t: T, colleagues: Colleague[]): Option[] =>
  colleagues.map((person) => ({
    value: person.id,
    label: person.me ? t("crm.me", { name: person.name }) : person.name,
  }));

type Known = { areas: Option[]; colleagues: Colleague[]; tags: string[] };

/** A dukan or a distributor someone wants to bring to TezDukan. Only the name is a must. */
export function leadFields(t: T, { areas, colleagues, tags }: Known): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "choice",
          name: "kind",
          label: t("fields.kind"),
          options: leadKinds.map((kind) => ({ value: kind, label: t(`options.kind.${kind}`) })),
        },
        { kind: "text", name: "name", label: t("fields.name"), max: 120, required: true },
        { kind: "text", name: "contact_name", label: t("fields.contact_name"), max: 120 },
        {
          kind: "phone",
          name: "phone",
          label: t("fields.phone"),
          hint: t("crm.phoneHint"),
          half: true,
        },
        { kind: "phone", name: "whatsapp", label: t("fields.whatsapp"), half: true },
      ],
    },
    {
      title: t("crm.workTitle"),
      fields: [
        {
          kind: "choice",
          name: "source",
          label: t("fields.source"),
          options: leadSources.map((source) => ({
            value: source,
            label: t(`options.source.${source}`),
          })),
          half: true,
        },
        {
          kind: "pick",
          name: "assigned_to",
          label: t("fields.assigned_to"),
          options: colleagueOptions(t, colleagues),
          none: t("crm.nobody"),
          half: true,
        },
        {
          kind: "rupees",
          name: "expected_monthly_paisa",
          label: t("fields.expected_monthly_paisa"),
          hint: t("crm.expectedHint"),
        },
        { kind: "tags", name: "tags", label: t("fields.tags"), known: tags },
        { kind: "long", name: "note", label: t("fields.lead_note"), max: 1000, rows: 3 },
      ],
    },
    {
      title: t("crm.placeTitle"),
      fields: [
        { kind: "pick", name: "area_id", label: t("fields.area_id"), options: areas, none: "–" },
        { kind: "text", name: "address", label: t("fields.address_line"), max: 300 },
        { kind: "spot", name: "lat", lng: "lng", label: t("crm.spot") },
      ],
    },
  ];
}

/** One thing to do, and when. */
export function taskFields(t: T, colleagues: Colleague[]): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "choice",
          name: "kind",
          label: t("crm.touch.how"),
          options: taskKinds.map((kind) => ({ value: kind, label: t(`options.kind.${kind}`) })),
        },
        { kind: "text", name: "title", label: t("crm.touch.todo"), max: 200, required: true },
        {
          kind: "moment",
          name: "due_at",
          label: t("fields.due_at"),
          required: true,
          half: true,
        },
        {
          kind: "pick",
          name: "assigned_to",
          label: t("fields.assigned_to"),
          options: colleagueOptions(t, colleagues),
          none: t("crm.nobody"),
          half: true,
        },
      ],
    },
  ];
}

/** What the team keeps about someone: words of its own, and who looks after them. */
export function cardFields(t: T, { colleagues, tags }: Omit<Known, "areas">): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "tags",
          name: "tags",
          label: t("fields.tags"),
          hint: t("crm.tagsHint"),
          known: tags,
        },
        {
          kind: "pick",
          name: "keeper_id",
          label: t("fields.keeper_id"),
          hint: t("crm.keeperHint"),
          options: colleagueOptions(t, colleagues),
          none: t("crm.nobody"),
        },
      ],
    },
  ];
}

/** How much one customer may order: like everyone, without limits, or limits of their own. */
export function limitFields(t: T): FieldGroup[] {
  const own = { field: "limits", is: ["own"] };
  const box = (spec: FieldSpec): FieldSpec => ({ ...spec, half: true, when: own });
  return [
    {
      fields: [
        {
          kind: "choice",
          name: "limits",
          label: t("fields.limits"),
          hint: t("crm.limits.hint"),
          options: limitKinds.map((kind) => ({ value: kind, label: t(`options.limits.${kind}`) })),
        },
        box({
          kind: "rupees",
          name: "order_paisa",
          label: t("fields.order_paisa"),
          placeholder: t("settings.noLimit"),
        }),
        box({
          kind: "number",
          name: "open_orders",
          label: t("fields.open_orders"),
          min: 1,
          max: 50,
          placeholder: t("settings.noLimit"),
        }),
      ],
    },
  ];
}
