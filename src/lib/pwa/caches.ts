/**
 * Service worker caches that hold one account's screens (HTML and RSC payloads). They are
 * cleared on sign-out so the next person on a shared shop phone cannot open them offline.
 * Shared with `src/app/sw.ts`.
 */
export const privateCacheNames = { pages: "pages", rsc: "pages-rsc" } as const;

/** Pages of the control panel: nothing of them is ever kept on the device. */
export const isPanelPath = (pathname: string): boolean =>
  /^(\/[a-zA-Z-]{2,7})?\/admin(\/|$)/.test(pathname);

/** A private photo (an identity card, a chat picture) behind a link that stops working. */
export const isSignedPhoto = (url: URL): boolean =>
  url.pathname.includes("/storage/v1/object/sign/") ||
  (url.searchParams.get("url") ?? "").includes("/storage/v1/object/sign/");

/** Deletes the private caches; safe to call where Cache Storage is unavailable. */
export async function clearPrivateCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  await Promise.all(Object.values(privateCacheNames).map((name) => caches.delete(name))).catch(
    () => undefined,
  );
}
