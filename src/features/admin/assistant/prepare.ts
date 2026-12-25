import "server-only";
import { z } from "zod";
import { defaultLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { plannedTitle } from "../activity/name";
import { getDescriber, type Preview, previewSchema } from "../core/describe";
import { failure } from "../core/failure";
import type { PatchValue } from "../core/types";
import { BadValue } from "./columns";
import type { TezCard } from "./schemas";
import type { Veil } from "./veil";

export type Prepared = {
  kind: "setting" | "entity" | "text" | "status" | "block" | "flag" | "order" | "broadcast";
  target: Record<string, string | null>;
  patch: Record<string, PatchValue>;
};

const answerSchema = z.object({ id: z.uuid(), kind: z.string(), preview: previewSchema });

/** What shuts something or speaks to many people gets a red or a louder button. */
function isStrong({ kind, target, patch }: Prepared): boolean {
  if (kind === "broadcast") return patch.audience !== "one";
  if (kind === "status") return patch.status !== "approved";
  if (kind === "block") return patch.blocked === true;
  if (kind === "order") return patch.status === "cancelled" || patch.status === "rejected";
  if (kind === "setting" && target.key === "maintenance") return patch.on === true;
  return kind === "setting" && target.key === "ordering" && patch.customer_orders === false;
}

/** What people will read comes before how many will read it. */
const firstFields = ["body", "audience", "people"];
const inOrder = (lines: TezCard["lines"]) => {
  const place = ({ field }: TezCard["lines"][number]) =>
    firstFields.includes(field) ? firstFields.indexOf(field) : firstFields.length;
  return lines.toSorted((a, b) => place(a) - place(b));
};

/** The log says "changed" where another record is meant; on a card its name has to stand. */
function withNames(lines: TezCard["lines"], { before, after }: Preview, veil: Veil) {
  const names = (value: unknown): string | null => {
    const ids = (Array.isArray(value) ? value : [value]).map((id) => veil.nameOfId(id));
    return ids.length > 0 && ids.every((name) => name !== null) ? ids.join(", ") : null;
  };
  return lines.map((line) => {
    const now = names(after?.[line.field]);
    return now === null ? line : { ...line, before: names(before?.[line.field]), after: now };
  });
}

/**
 * Writes a change down (admin_prepare tries it out and undoes it at once) and makes the card
 * the person confirms. What the database refuses becomes a sentence for the model.
 */
export async function prepare(
  change: Prepared,
  at: string | null,
  { veil, asked }: { veil: Veil; asked: string },
): Promise<TezCard> {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_prepare", {
    p_kind: change.kind,
    p_target: change.target,
    p_patch: change.patch,
    ...(at ? { p_at: at } : null),
    p_transcript: asked,
  });
  if (error) {
    const { t } = await getDescriber(defaultLocale);
    const { error: key, field } = failure(error);
    if (error.message === "only_now") {
      throw new BadValue("this kind of change cannot be planned for later, only made now");
    }
    if (error.message === "not_by_assistant") {
      throw new BadValue("the team and the lock are never changed by you: open their page instead");
    }
    if (key === "generic") throw new Error(error.message);
    throw new BadValue([t(`errors.${key}`), field ? `(${field})` : null].filter(Boolean).join(" "));
  }
  const { id, kind, preview } = answerSchema.parse(data);
  const describe = await getDescriber(defaultLocale);
  return {
    id,
    title: plannedTitle(describe.t, { kind, preview }),
    lines: inOrder(withNames(describe.lines(preview), preview, veil)),
    at: at && formatDateTime(at),
    strong: isStrong(change),
  };
}
