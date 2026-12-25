import { expect, type Page } from "@playwright/test";
import { createConfirmedUser, giveTeamRole } from "./admin";
import { messages } from "./messages";

/**
 * The control panel opens with a password and then a PIN of the person's own. Every test makes
 * its own member of the team, so two viewports never choose a PIN for the same account.
 */
const { auth, admin } = messages.en;
export const PIN = "2749";
const PASSWORD = "Panel-Test-9137";

const throwawayNumber = () => `0396${String(Math.floor(1_000_000 + Math.random() * 8_999_999))}`;
const toE164 = (national: string) => `+92${national.slice(1)}`;

/** A new member of the team: an owner, or an employee with only the desks given. */
export async function createTeamMember(name: string, desks?: string[]) {
  const phone = throwawayNumber();
  await createConfirmedUser(toE164(phone), PASSWORD, name);
  await giveTeamRole(toE164(phone), desks);
  return { phone, e164: toE164(phone) };
}

/** Signs in and stops at the door of the panel. */
export async function signInToTeam(page: Page, baseURL: string, phone: string) {
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "en", url: baseURL }]);
  await page.goto(`${baseURL}/login`, { waitUntil: "networkidle" });
  await page.getByLabel(auth.phoneLabel).fill(phone);
  await page.getByLabel(auth.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: auth.signIn }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(`${baseURL}/admin`, { waitUntil: "networkidle" });
  await expect(page).toHaveURL(/\/admin\/lock/);
}

/** The first time: choose a PIN, type it again, and put the paper code away. */
export async function choosePin(page: Page, pin = PIN) {
  await expect(page.getByRole("heading", { name: admin.lock.newTitle })).toBeVisible();
  // The digits are read by the page's script: typed before it runs, they are lost.
  await page.waitForLoadState("networkidle");
  await page.keyboard.type(pin);
  await expect(page.getByRole("heading", { name: admin.lock.repeatTitle })).toBeVisible();
  await page.keyboard.type(pin);
  await page.getByRole("button", { name: admin.lock.paperDone }).click();
  // The first page also makes this the person's role on this device; go on when it is there.
  await expect(page).not.toHaveURL(/\/admin\/lock/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState("networkidle");
}

/** Everything at once: a new member of the team with the panel open in front of them. */
export async function openPanel(page: Page, baseURL: string, name: string, desks?: string[]) {
  const member = await createTeamMember(name, desks);
  await signInToTeam(page, baseURL, member.phone);
  await choosePin(page);
  return member;
}
