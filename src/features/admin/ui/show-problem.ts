/**
 * After a save that was stopped: brings the first box with a problem into view and puts the
 * cursor in it. A long form would otherwise seem to do nothing. Boxes and lines that say what is
 * wrong carry `data-problem`.
 */
export function showProblem(form: HTMLElement | null) {
  if (!form) return;
  // Two frames: the marks are drawn by then.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const box = form.querySelector<HTMLElement>("[data-problem]");
      if (!box) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
      box
        .querySelector<HTMLElement>("input, textarea, select, button:not([disabled])")
        ?.focus({ preventScroll: true });
    }),
  );
}
