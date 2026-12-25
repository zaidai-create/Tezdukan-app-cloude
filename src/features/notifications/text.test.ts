import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import ur from "../../../messages/ur.json";
import { inScope, type NotificationScope } from "./schemas";
import { notificationText } from "./text";

const tEn = createTranslator({ locale: "en", messages: en, namespace: "notifications" });
const tUr = createTranslator({ locale: "ur", messages: ur, namespace: "notifications" });

describe("notificationText", () => {
  it("writes known events in the reader's language from their facts", () => {
    const n = {
      title: "Please confirm order TD-000123",
      body: "Indus Traders · Rs 25,000. Tap to confirm.",
      data: {
        event: "order.confirmation_requested",
        order_number: "TD-000123",
        org_name: "Indus Traders",
        total_paisa: 2_500_000,
      },
    };
    expect(notificationText(tEn, n)).toEqual({
      title: "Please confirm order TD-000123",
      body: "Indus Traders · Rs 25,000. Tap to confirm.",
    });
    expect(notificationText(tUr, n).title).toBe("آرڈر TD-000123 کنفرم کریں");
  });

  it("keeps the stored body when the event only has a title template", () => {
    const n = {
      title: "New order TD-000124",
      body: "Rehman Kiryana · Rs 12,500",
      data: { event: "order.created", order_number: "TD-000124" },
    };
    expect(notificationText(tUr, n)).toEqual({
      title: "نیا آرڈر TD-000124",
      body: "Rehman Kiryana · Rs 12,500",
    });
  });

  it("falls back to the stored text for events it does not know", () => {
    const n = { title: "Rehman Kiryana", body: "Kal delivery?", data: { event: "chat.message" } };
    expect(notificationText(tEn, n)).toEqual({ title: "Rehman Kiryana", body: "Kal delivery?" });
  });
});

describe("notificationText for the team and for a coupon given to someone", () => {
  it("says a follow-up of a rule in the reader's language, from the rule and its numbers", () => {
    const n = {
      title: "No order yet after 3 days",
      body: "Hassan Kiryana",
      data: {
        event: "crm.due",
        title: "No order yet after 3 days",
        rule: "dukan_new",
        facts: { days: 3 },
        name: "Hassan Kiryana",
      },
    };
    expect(notificationText(tEn, n)).toEqual({
      title: tEn("events.crmDue", {
        title: tEn("events.taskRules.dukan_new", { days: 3 }),
      }),
      body: "Hassan Kiryana",
    });
    expect(notificationText(tUr, n).title).toContain("3");
    expect(notificationText(tUr, n).title).not.toContain("No order");
  });

  it("keeps the words a colleague typed for a follow-up of their own", () => {
    const n = {
      title: "Call Haji Aslam",
      body: "Bismillah General Store",
      data: { event: "crm.due", title: "Call Haji Aslam", rule: null, name: "" },
    };
    expect(notificationText(tUr, n).title).toContain("Call Haji Aslam");
    expect(notificationText(tUr, n).body).toBeNull();
  });

  it("tells the last day a coupon works, not the moment it stops", () => {
    const n = {
      title: "Rs 100 off your next order",
      body: "Use SORRY7KM2 by 31/12/2026.",
      data: {
        event: "coupon.sorry",
        code: "SORRY7KM2",
        amount_paisa: 10_000,
        // Midnight in Karachi.
        ends_at: "2026-12-31T19:00:00Z",
      },
    };
    const said = notificationText(tEn, n);
    expect(said.title).toContain("Rs 100");
    expect(said.body).toContain("SORRY7KM2");
    expect(said.body).toContain("31/12/2026");
  });

  it("falls back to the stored words when the facts of a coupon are missing", () => {
    const n = { title: "Rs 100 off", body: "Use SORRY7KM2.", data: { event: "coupon.sorry" } };
    expect(notificationText(tEn, n)).toEqual({ title: "Rs 100 off", body: "Use SORRY7KM2." });
  });
});

describe("inScope", () => {
  const dukan: NotificationScope = { userId: "u", role: "dukandar", contextId: "shop-1" };
  const distributor: NotificationScope = { userId: "u", role: "distributor", contextId: "org-1" };
  const customer: NotificationScope = { userId: "u", role: "customer", contextId: null };

  it("shows a dukan only its own shop's alerts", () => {
    expect(inScope(dukan, { shop_id: "shop-1", org_id: null })).toBe(true);
    expect(inScope(dukan, { shop_id: null, org_id: "org-1" })).toBe(false);
  });

  it("shows a distributor only its organization's alerts", () => {
    expect(inScope(distributor, { shop_id: null, org_id: "org-1" })).toBe(true);
    expect(inScope(distributor, { shop_id: null, org_id: "org-2" })).toBe(false);
  });

  it("shows a customer only personal alerts", () => {
    expect(inScope(customer, { shop_id: null, org_id: null })).toBe(true);
    expect(inScope(customer, { shop_id: "shop-1", org_id: null })).toBe(false);
  });
});

describe("notificationText for orders that wait too long", () => {
  const facts = { order_number: "C-1", shop_name: "Madina Mart", minutes: 12, orders: 3, count: 4 };
  const say = (event: string, more = {}) =>
    notificationText(tEn, { title: "x", body: "y", data: { event, ...facts, ...more } });
  it("reminds the dukan in the words of the step", () => {
    expect(say("customer_order.remind", { step: "accept" }).title).toBe("Order C-1 is waiting");
    expect(say("customer_order.remind", { step: "pack" }).title).toBe("Is order C-1 packed?");
    expect(say("customer_order.remind", { step: "road" }).title).toBe("Is order C-1 delivered?");
  });
  it("tells the shopper, the dukan and the team what happened", () => {
    expect(say("customer_order.no_answer").title).toBe("Madina Mart did not answer");
    expect(say("customer_order.missed").body).toContain("12 minutes");
    expect(say("shop.closed_by_itself").body).toContain("3 orders in a row");
    expect(say("order.late", { step: "pack" }).body).toContain("still packing after 12 minutes");
    expect(say("orders.late").title).toBe("4 orders are late");
    expect(say("shop.missed_orders").title).toBe("Madina Mart is closed in the app");
  });
});

describe("notificationText for customer care", () => {
  const say = (event: string, more = {}) =>
    notificationText(tEn, { title: "x", body: "y", data: { event, name: "Sana", ...more } });
  it("tells an employee what is theirs", () => {
    expect(say("support.team_requested").title).toBe("Sana needs help");
    expect(say("support.assigned", { by: "Asif" })).toEqual({
      title: "A chat for you: Sana",
      body: "From Asif",
    });
    expect(say("support.assigned", { by: "Asif", note: "Call after 5" }).body).toBe("Call after 5");
    expect(say("support.freed", { count: 3 }).title).toBe("3 chats need someone");
  });
  it("says how long somebody waits", () => {
    expect(say("support.late", { minutes: 16 }).body).toBe("16 minutes so far");
    expect(say("support.very_late", { minutes: 50 }).title).toBe("Sana still has no answer");
  });
  it("asks the person how it went", () => {
    expect(say("support.finished").title).toBe("How did we do?");
  });
});
