import type { FieldGroup, Option } from "../core/fields";
import type { T } from "../shops/fields";
import { vehicles } from "./schemas";

/** Who the rider is and what they ride. The same boxes add a new one. */
export function riderFields(t: T, areas: Option[]): FieldGroup[] {
  return [
    {
      fields: [
        { kind: "text", name: "name", label: t("fields.name"), max: 80, required: true },
        {
          kind: "phone",
          name: "phone",
          label: t("fields.phone"),
          hint: t("riders.phoneHint"),
          required: true,
        },
        {
          kind: "choice",
          name: "vehicle",
          label: t("fields.vehicle"),
          options: vehicles.map((value) => ({ value, label: t(`options.vehicle.${value}`) })),
          required: true,
        },
        {
          kind: "text",
          name: "plate",
          label: t("fields.plate"),
          max: 20,
          dir: "ltr",
          half: true,
          when: { field: "vehicle", is: ["bike", "car"] },
        },
        {
          kind: "pick",
          name: "area_id",
          label: t("fields.area_id"),
          options: areas,
          none: t("riders.anywhere"),
          half: true,
        },
        {
          kind: "rupees",
          name: "pay_paisa",
          label: t("fields.pay_paisa"),
          hint: t("riders.payHint"),
          half: true,
        },
        { kind: "long", name: "note", label: t("fields.note"), max: 300, rows: 2, dir: "auto" },
      ],
    },
  ];
}
