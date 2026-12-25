import { expect, type Page, test } from "@playwright/test";
import { expectAccessible } from "./support/a11y";
import { deleteUserByPhone, endTeamRole } from "./support/admin";
import { messages } from "./support/messages";
import { choosePin, createTeamMember, openPanel, PIN, signInToTeam } from "./support/panel";

/**
 * The control panel of the TezDukan team: shut until the password and the PIN are right, every
 * page readable in light and dark on a phone and a computer, and an employee sees their own desk.
 */
const { admin } = messages.en;
const members: string[] = [];

test.afterAll(async () => {
  for (const e164 of members) {
    await endTeamRole(e164).catch(() => undefined);
    await deleteUserByPhone(e164).catch(() => undefined);
  }
});

/** Every page of the panel, with each of its tabs. */
const tabs: Record<string, string[]> = {
  "": [""],
  "/live": ["board", "map", "rules"],
  "/approvals": [""],
  "/crm": ["pipeline", "followups", "customers", "results"],
  "/crm/upload": [""],
  "/shops": [""],
  "/distributors": [""],
  "/users": [""],
  "/orders": [""],
  "/quality": ["dukans", "customers", "rules"],
  "/delivery": [""],
  "/riders": ["now", "riders", "rules"],
  "/catalog": ["products", "brands", "categories"],
  "/catalog/upload": [""],
  "/support": ["chats", "questions", "replies", "team", "rules"],
  "/promotions": ["banners", "coupons", "featured", "schemes"],
  "/broadcast": [""],
  "/automatic": [""],
  "/reviews": [""],
  "/control": [""],
  "/content": ["pages", "words"],
  "/money": [""],
  "/reports": [""],
  "/team": [""],
  "/security": ["mine", "team", "rules"],
  "/activity": ["log", "schedule", "system"],
  "/account": [""],
};
const pages = Object.entries(tabs).flatMap(([path, names]) =>
  names.map((name) => (name ? `${path}?tab=${name}` : path)),
);

/** The page is there, fits the screen, and says what it is. */
async function expectPanelPage(page: Page, path: string) {
  await page.goto(`/admin${path}`, { waitUntil: "networkidle" });
  expect(new URL(page.url()).pathname, path).toBe(`/admin${path.split("?")[0]}`);
  await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
  const tooWide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect.soft(tooWide, `${path} is wider than the screen`).toBeLessThanOrEqual(1);
}

test.describe("control panel", () => {
  test("opens with a password and a PIN, and shuts again", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const member = await createTeamMember("Panel Owner");
    members.push(member.e164);
    await signInToTeam(page, baseURL ?? "", member.phone);

    // The password alone opens nothing: no page, no file, no answer from Tez.
    await page.goto("/admin/users", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/admin\/lock/);
    const file = await page.request.get("/admin/export/orders");
    expect(file.headers()["content-type"] ?? "").not.toContain("csv");
    const tez = await page.request.post("/api/tez", { data: { message: "hello", history: [] } });
    expect(tez.ok()).toBe(false);

    await page.keyboard.type("1234");
    await expect(page.getByText(admin.lock.errors.weak_pin)).toBeVisible();
    await expectAccessible(page);
    await choosePin(page);
    await expect(page).toHaveURL(/\/admin\/users$/);

    await page.goto("/admin/security", { waitUntil: "networkidle" });
    // On a phone the lock is at the end of the menu.
    const lock = page.getByRole("button", { name: admin.lock.lockNow });
    if (!(await lock.isVisible())) {
      await page.getByRole("button", { name: messages.en.nav.openMenu }).click();
    }
    await lock.click();
    await expect(page).toHaveURL(/\/admin\/lock/);
    await expect(page.getByRole("heading", { name: admin.lock.enterPin })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.keyboard.type("8351");
    await expect(page.getByText(admin.lock.errors.wrong_pin)).toBeVisible();
    await page.keyboard.type(PIN);
    await expect(page).toHaveURL(/\/admin(\/security)?$/);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`every page is readable (${theme})`, async ({ page, baseURL }) => {
      test.setTimeout(300_000);
      await page.context().addCookies([{ name: "td_theme", value: theme, url: baseURL ?? "" }]);
      const member = await openPanel(page, baseURL ?? "", `Panel ${theme}`);
      members.push(member.e164);
      await expect(page.locator("html")).toHaveClass(
        theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/,
      );
      const problems: string[] = [];
      for (const path of pages) {
        await expectPanelPage(page, path);
        await expectAccessible(page).catch((error: Error) =>
          problems.push(`/admin${path}\n${error.message.split("\n\n")[0]}`),
        );
      }
      expect(problems, problems.join("\n\n")).toEqual([]);
    });
  }

  test("an employee sees their own desk and nothing else", async ({ page, baseURL }, testInfo) => {
    test.setTimeout(90_000);
    const member = await openPanel(page, baseURL ?? "", "Panel Employee", ["crm"]);
    members.push(member.e164);
    for (const path of ["/money", "/team", "/control", "/promotions", "/broadcast", "/approvals"]) {
      await page.goto(`/admin${path}`);
      await expect(page.getByRole("heading", { name: admin.noDesk.title }), path).toBeVisible();
    }
    const file = await page.request.get("/admin/export/money");
    expect(file.headers()["content-type"] ?? "").not.toContain("csv");

    // Their own work: a new lead, one step further, and back again.
    const name = `Test Kiryana ${testInfo.project.name} ${Date.now().toString().slice(-6)}`;
    await page.goto("/admin/crm", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: admin.crm.add }).first().click();
    const form = page.getByRole("dialog");
    await form.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await form
      .getByRole("button", { name: /^(Save|Add)/ })
      .last()
      .click();
    await expect(page.getByText(name).first()).toBeVisible();
    await page.goto("/admin/crm", { waitUntil: "networkidle" });
    await page
      .getByRole("button", { name: admin.crm.moveLabel.replace("{name}", name) })
      .filter({ visible: true })
      .first()
      .click();
    await page.getByRole("menuitem", { name: admin.options.stage.visited }).click();
    const said = admin.crm.moved.replace("{name}", name).replace("{stage}", "Visited");
    await expect(page.getByText(said)).toBeVisible();
    await page.getByRole("button", { name: admin.saved.undo }).first().click();
    await expect(page.getByText(admin.saved.undone)).toBeVisible();
  });

  test("Tez opens on every page and says when it has no key", async ({ page, baseURL }) => {
    test.skip(Boolean(process.env.GEMINI_API_KEY), "Only without a key: nothing is sent out");
    test.setTimeout(90_000);
    const member = await openPanel(page, baseURL ?? "", "Panel Tez");
    members.push(member.e164);
    await page.goto("/admin/shops", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: admin.shell.askTez }).filter({ visible: true }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText(admin.tez.privacy)).toBeVisible();
    await expectAccessible(page);
    await sheet.getByLabel(admin.tez.inputLabel).fill("Aaj kitne order aaye?");
    await sheet.getByLabel(admin.tez.inputLabel).press("Enter");
    await expect(sheet.getByText(admin.tez.problems.ai_not_configured)).toBeVisible();
  });
});
