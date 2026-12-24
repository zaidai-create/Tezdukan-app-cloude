import { type AnchorHTMLAttributes, type MouseEvent, useEffect, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
window.addEventListener("popstate", tell);

export function go(to: string, replace = false) {
  if (to === location.pathname + location.search + location.hash) return;
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  tell();
  if (!replace && !to.includes("#")) window.scrollTo(0, 0);
}
export const back = (otherwise: string) => (history.length > 1 ? history.back() : go(otherwise, true));

export function useRoute() {
  const href = useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => location.pathname + location.search + location.hash,
  );
  const url = new URL(href, location.origin);
  return { path: url.pathname, parts: url.pathname.split("/").filter(Boolean).map(decodeURIComponent), query: url.searchParams, hash: url.hash.slice(1) };
}

/** A link inside the app. Opening it in a new tab works as with any link. */
export function A({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return (
    <a
      href={to}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go(to);
      }}
      {...rest}
    />
  );
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
