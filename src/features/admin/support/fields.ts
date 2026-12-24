import { helpAudiences, topicIcons } from "@/features/help/topics";
import type { FieldGroup, Option } from "../core/fields";
import { customerScreens, dukanScreens, orgScreens } from "../core/places";
import type { T } from "../shops/fields";

/** A subject of the help centre. Limits match the checks in the database. */
export function topicFields(t: T): FieldGroup[] {
  return [
    {
      fields: [
        { kind: "text", name: "name", label: t("support.inEnglish"), max: 60, required: true },
        { kind: "text", name: "name_ur", label: t("support.inUrdu"), max: 60, dir: "rtl" },
        { kind: "text", name: "name_roman", label: t("support.inRoman"), max: 60 },
        {
          kind: "choice",
          name: "icon",
          label: t("support.icon"),
          options: Object.keys(topicIcons).map((icon) => ({
            value: icon,
            label: t(`options.icon.${icon as keyof typeof topicIcons}`),
          })),
        },
      ],
    },
  ];
}

/** A question and its answer, in the three languages the app speaks. */
export function questionFields(t: T, topics: Option[]): FieldGroup[] {
  const both = (
    tongue: "" | "_ur" | "_roman",
    title: string,
    dir: "ltr" | "rtl",
    hint?: string,
  ): FieldGroup => ({
    title,
    hint,
    fields: [
      {
        kind: "text",
        name: `question${tongue}`,
        label: t("support.question"),
        max: 200,
        dir,
        required: tongue === "",
      },
      {
        kind: "long",
        name: `answer${tongue}`,
        label: t("support.answer"),
        max: 2000,
        rows: 4,
        dir,
        required: tongue === "",
      },
    ],
  });
  return [
    {
      fields: [
        {
          kind: "pick",
          name: "topic_id",
          label: t("support.topic"),
          options: topics,
          required: true,
        },
        {
          kind: "chips",
          name: "audiences",
          label: t("support.forWhom"),
          hint: t("support.forWhomHint"),
          required: true,
          options: helpAudiences.map((audience) => ({
            value: audience,
            label: t(`options.audience.${audience}`),
          })),
        },
      ],
    },
    both("", t("support.inEnglish"), "ltr"),
    both("_ur", t("support.inUrdu"), "rtl"),
    both("_roman", t("support.inRoman"), "ltr", t("support.missingHint")),
    {
      fields: [
        {
          kind: "link",
          name: "link",
          label: t("support.linkLabel"),
          hint: t("support.linkHint"),
          places: [...customerScreens(t), ...dukanScreens(t), ...orgScreens(t)],
          none: t("support.noLink"),
        },
      ],
    },
  ];
}

/** An answer the team sends with one tap. */
export function replyFields(t: T, topics: Option[]): FieldGroup[] {
  return [
    {
      fields: [
        {
          kind: "text",
          name: "title",
          label: t("support.replyTitle"),
          hint: t("support.replyTitleHint"),
          max: 80,
          required: true,
        },
        {
          kind: "pick",
          name: "topic_id",
          label: t("support.topic"),
          hint: t("support.replyTopicHint"),
          options: topics,
          none: t("support.anyTopic"),
        },
      ],
    },
    {
      title: t("support.replyWords"),
      hint: t("support.missingHint"),
      fields: [
        {
          kind: "long",
          name: "body",
          label: t("support.inEnglish"),
          max: 1000,
          rows: 3,
          required: true,
        },
        {
          kind: "long",
          name: "body_ur",
          label: t("support.inUrdu"),
          max: 1000,
          rows: 3,
          dir: "rtl",
        },
        { kind: "long", name: "body_roman", label: t("support.inRoman"), max: 1000, rows: 3 },
      ],
    },
  ];
}
