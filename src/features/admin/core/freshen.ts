import "server-only";
import { refresh, updateTag } from "next/cache";
import { after } from "next/server";
import { HELP_TAG } from "@/features/help/tag";
import { CONTENT_PAGES_TAG } from "@/features/legal/data";
import { flushPushOutboxQuietly } from "@/features/notifications/dispatch";
import { APP_TEXTS_TAG } from "@/i18n/overrides";

const helpEntities: readonly (string | null | undefined)[] = ["topic", "question"];

/** Words, legal pages and help answers are part of the pages' static shell: build those again. */
export function freshen(
  changes: readonly { kind: string; target: { entity?: string | null } }[],
): void {
  if (changes.some((change) => change.kind === "text")) updateTag(APP_TEXTS_TAG);
  if (changes.some((change) => change.target.entity === "page")) updateTag(CONTENT_PAGES_TAG);
  if (changes.some((change) => helpEntities.includes(change.target.entity))) updateTag(HELP_TAG);
}

/** The end of every change: people it tells hear it now, and the page reads itself again. */
export function finish(): void {
  // Changes may tell people (a dukan paused, an order moved): send the push now.
  after(flushPushOutboxQuietly);
  refresh();
}
