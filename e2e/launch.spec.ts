import { expect, test } from "@playwright/test";
import { messages } from "./support/messages";

/**
 * Opening the app: the intro (a poster with Skip) the first time on a phone, then only a short
 * brand splash that leaves as soon as the app is live, so the app opens as fast as it can.
 */
const { auth, launchAd, brand } = messages.en;

test("the intro shows once; later openings get a short splash that leaves on its own", async ({
  page,
  baseURL,
}) => {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: baseURL ?? "" }]);
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel(auth.phoneLabel).fill("03000000006");
  await page.getByLabel(auth.passwordLabel, { exact: true }).fill("TezDukan-Demo-1");
  await page.getByRole("button", { name: auth.signIn }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/?launchAd=1");
  const opening = page.locator("[data-launch-ad]");
  await expect(opening.getByRole("button", { name: launchAd.skip })).toBeVisible();
  await opening.getByRole("button", { name: launchAd.skip }).click();
  await expect(opening).toBeHidden();

  await page.goto("/?launchAd=splash");
  await expect(opening.getByText(brand.tagline)).toBeVisible();
  await expect(opening.getByRole("button", { name: launchAd.skip })).toBeHidden();
  await expect(opening).toBeHidden({ timeout: 5_000 });
});
