import { ANDROID_APP_COOKIE, androidAppReferrer } from "@/lib/app-release";

const SESSION_KEY = "td_in_android_app";

function sessionStore(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Chrome names the Android app as the referrer of the first page only, so the tab remembers it.
 */
export function inAndroidApp(): boolean {
  const session = sessionStore();
  if (document.referrer.startsWith(androidAppReferrer)) session?.setItem(SESSION_KEY, "1");
  return session?.getItem(SESSION_KEY) === "1";
}

/** The versionCode of the installed app; 0 when it did not say. */
export function installedVersion(): number {
  const match = document.cookie.match(new RegExp(`(?:^|; )${ANDROID_APP_COOKIE}=(\\d+)`));
  return Number(match?.[1] ?? 0);
}

export type AppKind = "android" | "installed" | "web";

/** The TezDukan app, the site kept on the home screen, or a browser tab. */
export function appKind(): AppKind {
  if (inAndroidApp()) return "android";
  return window.matchMedia("(display-mode: standalone)").matches ? "installed" : "web";
}
