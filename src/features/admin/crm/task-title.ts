import type { T } from "../shops/fields";
import type { Task } from "./schemas";

/** Rules the panel writes follow-ups by (private.run_rules); their words are in every language. */
export const taskRules = ["dukan_new", "dukan_quiet", "dukan_missed", "review_bad"] as const;

const numberIn = (data: Task["data"], key: string) =>
  typeof data?.[key] === "number" ? data[key] : 0;

/** What to do, in the reader's language: a person's own words, or those of the rule. */
export function taskTitle(t: T, { rule, title, data }: Pick<Task, "rule" | "title" | "data">) {
  const known = taskRules.find((item) => item === rule);
  if (!known) return title;
  return t(`crm.rules.${known}`, {
    days: numberIn(data, "days"),
    orders: numberIn(data, "orders"),
    stars: numberIn(data, "stars"),
  });
}
