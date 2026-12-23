/** Session flag: the opening screen has been shown in this tab. */
export const LAUNCH_AD_KEY = "td-launch-ad";
/** Kept for good: the full intro (the poster with Skip) has been seen once on this phone. */
export const LAUNCH_INTRO_KEY = "td-launch-intro";
/** Kept while the team has the opening screen switched off in the control panel. */
export const LAUNCH_AD_OFF_KEY = "td-launch-off";
/** Class on <html> that hides the opening screen (seen this session, or an automated browser). */
export const LAUNCH_AD_SEEN_CLASS = "td-ad-seen";
/** Class on <html> for a returning shopper: the short brand splash instead of the intro. */
export const LAUNCH_SPLASH_CLASS = "td-launch-splash";

/**
 * Runs before first paint, just before the opening screen in the server HTML: hides it when it
 * was already shown in this tab, so a reload never flashes it, and picks the short splash once
 * the intro has been seen on this phone. Automated browsers (tests, crawlers) skip it unless the
 * address asks for it with ?launchAd=1 (or ?launchAd=splash).
 */
export const launchAdBootScript = `(function(){var h=document.documentElement;try{var q=location.search,f=q.indexOf("launchAd=")>-1;if(!f&&(navigator.webdriver||localStorage.getItem("${LAUNCH_AD_OFF_KEY}")||sessionStorage.getItem("${LAUNCH_AD_KEY}"))){h.classList.add("${LAUNCH_AD_SEEN_CLASS}");return}if(q.indexOf("launchAd=splash")>-1||(q.indexOf("launchAd=1")<0&&localStorage.getItem("${LAUNCH_INTRO_KEY}")))h.classList.add("${LAUNCH_SPLASH_CLASS}")}catch(e){h.classList.add("${LAUNCH_AD_SEEN_CLASS}")}})();`;

/**
 * The opening screen paints before the app can ask the server, so its switch is remembered on
 * the phone: turning it off hides one that is showing now and skips it on the next openings.
 */
export function rememberLaunchAd(on: boolean) {
  try {
    if (on) localStorage.removeItem(LAUNCH_AD_OFF_KEY);
    else localStorage.setItem(LAUNCH_AD_OFF_KEY, "1");
  } catch {
    // Storage blocked: the opening screen just shows as usual.
  }
  if (!on) document.documentElement.classList.add(LAUNCH_AD_SEEN_CLASS);
}
