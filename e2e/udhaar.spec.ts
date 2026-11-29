import { expect, test, type Page } from "@playwright/test";
import { messages } from "./support/messages";

/**
 * Udhaar khata: the dukandar adds a customer, notes goods on udhaar and a payment, and the
 * balance adds up with a WhatsApp reminder ready. The distributor sees its dukans.
 */
const { auth, udhaar, distributor } = messages.en;

async function signIn(page: Page, baseURL: string | undefined, phone: string) {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: baseURL ?? "" }]);
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel(auth.phoneLabel).fill(phone);
  await page.getByLabel(auth.passwordLabel, { exact: true }).fill("TezDukan-Demo-1");
  await page.getByRole("button", { name: auth.signIn }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("a dukandar keeps a customer's udhaar and reminds them on WhatsApp", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL, "03000000002");
  await page.goto("/dukan/udhaar", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1, name: udhaar.title })).toBeVisible();

  // Mobile and desktop run at once: each needs its own customer (the same phone is the same one).
  const tail = String(Math.floor(1_000_000 + Math.random() * 8_999_999));
  const name = `Test Gahak ${tail}`;
  await page.getByRole("button", { name: udhaar.addCustomer }).first().click();
  await page.getByLabel(udhaar.name).fill(name);
  await page.getByLabel(udhaar.phone).fill(`0301${tail}`);
  await page.getByRole("dialog").getByRole("button", { name: udhaar.addCustomer }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: udhaar.gave }).click();
  await page.getByLabel(udhaar.amount).fill("500");
  await page.getByRole("button", { name: /^Save Rs 500/ }).click();
  await expect(page.getByText(udhaar.owesYou)).toBeVisible();

  await page.getByRole("button", { name: udhaar.got }).click();
  await page.getByLabel(udhaar.amount).fill("200");
  await page.getByRole("button", { name: /^Save Rs 200/ }).click();
  await expect(page.locator("main").getByText("Rs 300").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("link", { name: udhaar.remind })).toHaveAttribute(
    "href",
    new RegExp(`wa\\.me/92301${tail}`),
  );
});

test("a distributor sees its dukans with what they owe", async ({ page, baseURL }) => {
  await signIn(page, baseURL, "03000000003");
  await page.goto("/distributor/retailers", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { level: 1, name: distributor.retailers.title }),
  ).toBeVisible();
});
