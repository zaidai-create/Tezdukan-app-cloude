import { type Page, test } from "@playwright/test";
import { deleteUserByPhone, endTeamRole } from "../support/admin";
import { choosePin, createTeamMember, signInToTeam } from "../support/panel";

/**
 * Screenshots of the control panel for design review: the lock, the first page and the pages the
 * team lives in, light and dark. Needs the demo seed.
 */
const pages = [
  "",
  "/live",
  "/crm",
  "/shops",
  "/orders",
  "/quality",
  "/delivery",
  "/catalog",
  "/support",
  "/promotions",
  "/broadcast",
  "/control",
  "/money",
  "/reports",
  "/riders",
  "/team",
  "/security?tab=rules",
  "/activity",
];

async function capture(page: Page, name: string, project: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  const viewport = project.replace("screenshots-", "");
  await page.screenshot({
    path: `e2e/__screenshots__/${viewport}/${name}.png`,
    animations: "disabled",
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`control panel (${theme})`, async ({ page, baseURL }, testInfo) => {
    test.setTimeout(180_000);
    const base = baseURL ?? "";
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.context().addCookies([{ name: "td_theme", value: theme, url: base }]);
    const member = await createTeamMember("Sana Sheikh");
    await signInToTeam(page, base, member.phone);
    await capture(page, `panel-lock-${theme}`, testInfo.project.name);
    await choosePin(page);
    for (const path of pages) {
      await page.goto(`/admin${path}`);
      const name = path.replace(/^\//, "").replace(/\W+/g, "-") || "home";
      await capture(page, `panel-${name}-${theme}`, testInfo.project.name);
    }
    await endTeamRole(member.e164);
    await deleteUserByPhone(member.e164).catch(() => undefined);
  });
}
