/** Day or night colours: as the phone is set, or as the person chose here. */
export type Mode = "auto" | "light" | "dark";
const KEY = "wi.mode";
const night = matchMedia("(prefers-color-scheme: dark)");

export function mode(): Mode {
  try {
    const kept = localStorage.getItem(KEY);
    if (kept === "light" || kept === "dark") return kept;
  } catch {
    /* no storage: as the phone is set */
  }
  return "auto";
}
export function light() {
  const m = mode();
  document.documentElement.dataset.mode = m === "auto" ? (night.matches ? "dark" : "light") : m;
}
export function setMode(m: Mode) {
  try {
    if (m === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, m);
  } catch {
    /* no storage */
  }
  light();
}
night.addEventListener("change", light);
