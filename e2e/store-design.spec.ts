import { expect, test, type Locator, type Page } from "@playwright/test";
import { messages } from "./support/messages";

/**
 * Store design: the dukandar picks a theme and writes an announcement that shoppers then see
 * on the dukan's page; the distributor opens its brand page.
 */
const { auth, storeDesign } = messages.en;

async function signIn(page: Page, baseURL: string | undefined, phone: string) {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: baseURL ?? "" }]);
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel(auth.phoneLabel).fill(phone);
  await page.getByLabel(auth.passwordLabel, { exact: true }).fill("TezDukan-Demo-1");
  await page.getByRole("button", { name: auth.signIn }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  // Let the post-login redirect finish so it cannot land on top of the next navigation.
  await page.waitForLoadState("networkidle");
}

/** Opens a page and retries if the login's late refresh pulls the browser back home. */
async function open(page: Page, path: string, ready: Locator) {
  await expect(async () => {
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(ready).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

test("a dukandar decorates the store and shoppers see the announcement", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL, "03000000002");
  await open(
    page,
    "/dukan/store/design",
    page.getByRole("heading", { level: 1, name: storeDesign.title }),
  );

  const note = `Fresh stock today ${Math.floor(Math.random() * 1_000_000)}`;
  await page.getByRole("radio", { name: storeDesign.themes.ocean }).click();
  await expect(page.getByRole("radio", { name: storeDesign.themes.ocean })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByLabel(storeDesign.announcement).fill(note);
  // The live preview follows the typing before anything is saved.
  await expect(page.getByText(note).first()).toBeVisible();
  await page.getByRole("button", { name: storeDesign.save }).click();
  await expect(page.getByText(storeDesign.saved)).toBeVisible({ timeout: 10_000 });

  await page.getByRole("link", { name: storeDesign.viewStore }).click();
  await page.waitForURL(/\/shops\//);
  // Mobile and desktop decorate the same dukan at once, so either run's note may be the latest.
  await expect(page.getByText(/^Fresh stock today \d+$/)).toBeVisible({ timeout: 15_000 });
});

test("a distributor opens its brand page", async ({ page, baseURL }) => {
  await signIn(page, baseURL, "03000000003");
  await page.goto("/distributor/brand", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1, name: storeDesign.brandTitle })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: storeDesign.theme })).toBeVisible();
});
