import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { notFound } from "next/navigation";
import * as rootParams from "next/root-params";
import { formats } from "./formats";
import { loadMessages, overrideMessages } from "./messages";
import { getWordOverrides } from "./overrides";
import { routing } from "./routing";

export default getRequestConfig(async ({ locale }) => {
  // Route Handlers and Server Actions pass the locale explicitly; pages read the root param.
  let resolved = locale;
  if (!resolved) {
    const fromParams = await rootParams.locale();
    if (!hasLocale(routing.locales, fromParams)) notFound();
    resolved = fromParams;
  }
  if (!hasLocale(routing.locales, resolved)) notFound();

  const [messages, words] = await Promise.all([loadMessages(resolved), getWordOverrides(resolved)]);
  return {
    locale: resolved,
    messages: overrideMessages(messages, words),
    timeZone: "Asia/Karachi",
    formats,
  };
});
