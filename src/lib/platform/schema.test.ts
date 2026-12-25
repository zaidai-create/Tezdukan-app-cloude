import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  announcementId,
  announcementShowing,
  announcementText,
  clockLabel,
  homeSectionIds,
  inLocale,
  moneySchema,
  orderingState,
  parsePlatform,
  platformDefaults,
  withinHours,
} from "./schema";

const at = (clock: string) => new Date(`2026-12-24T${clock}:00+05:00`);

describe("parsePlatform", () => {
  it("falls back to the same settings as the database", () => {
    const sql = readFileSync("supabase/tests/36_platform_control.test.sql", "utf8");
    const written = /\$json\$([\s\S]+?)\$json\$/.exec(sql)?.[1] ?? "null";
    // The commission rate is not public, so it is read apart from the rest.
    expect({ ...platformDefaults, money: moneySchema.parse({}) }).toEqual(JSON.parse(written));
  });

  it("is complete with nothing saved", () => {
    expect(platformDefaults.ordering.customer_orders).toBe(true);
    expect(platformDefaults.maintenance.on).toBe(false);
    expect(platformDefaults.delivery).toEqual({
      decided_by: "dukan",
      fee_paisa: 5000,
      free_above_paisa: 150000,
      min_order_paisa: 30000,
      eta_minutes: 45,
    });
    expect(platformDefaults.home.sections.map((s) => s.id)).toEqual([...homeSectionIds]);
  });

  it("keeps the good fields when one is rubbish", () => {
    const config = parsePlatform([
      { key: "delivery", value: { fee_paisa: "free", eta_minutes: 30 } },
      { key: "features", value: null },
      { key: "ordering", value: "off" },
      { key: "something_new", value: { a: 1 } },
    ]);
    expect(config.delivery.fee_paisa).toBe(5000);
    expect(config.delivery.eta_minutes).toBe(30);
    expect(config.features.assistant).toBe(true);
    expect(config.ordering.customer_orders).toBe(true);
  });

  it("adds home sections an older setting did not know", () => {
    const config = parsePlatform([
      { key: "home", value: { sections: [{ id: "deals", on: false }] } },
    ]);
    expect(config.home.sections[0]).toEqual({ id: "deals", on: false });
    expect(config.home.sections).toHaveLength(homeSectionIds.length);
  });
});

describe("words", () => {
  it("falls back to a language that was written", () => {
    const texts = { en: "Hello", ur: null, rl: " " };
    expect(inLocale(texts, "ur")).toBe("Hello");
    expect(inLocale({ en: null, ur: "سلام", rl: null }, "en")).toBe("سلام");
    expect(inLocale({ en: null, ur: null, rl: null }, "en")).toBeNull();
  });
});

describe("announcement", () => {
  const config = parsePlatform([
    {
      key: "announcement",
      value: {
        on: true,
        text_en: "Eid sale",
        audiences: ["customer"],
        starts_at: "2026-12-24T09:00:00+05:00",
        ends_at: "2026-12-24T21:00:00+05:00",
      },
    },
  ]);

  it("shows to its audience between its dates", () => {
    expect(announcementText(config, "ur-Latn")).toBe("Eid sale");
    expect(announcementShowing(config, "customer", at("12:00"))).toBe(true);
    expect(announcementShowing(config, "dukandar", at("12:00"))).toBe(false);
    expect(announcementShowing(config, "customer", at("08:59"))).toBe(false);
    expect(announcementShowing(config, "customer", at("21:00"))).toBe(false);
  });
});

describe("order hours", () => {
  it("are always open when not set", () => {
    expect(withinHours(null, null, at("03:00"))).toBe(true);
    expect(withinHours("09:00", null, at("03:00"))).toBe(true);
  });

  it("follow the clock in Pakistan", () => {
    expect(withinHours("09:00", "22:30", at("09:00"))).toBe(true);
    expect(withinHours("09:00", "22:30", at("22:29"))).toBe(true);
    expect(withinHours("09:00", "22:30", at("22:30"))).toBe(false);
  });

  it("may cross midnight", () => {
    expect(withinHours("10:00", "02:00", at("01:30"))).toBe(true);
    expect(withinHours("10:00", "02:00", at("02:00"))).toBe(false);
    expect(withinHours("10:00", "02:00", at("09:59"))).toBe(false);
  });

  it("close customer orders but not a dukan's stock orders", () => {
    const config = parsePlatform([
      { key: "ordering", value: { opens_at: "09:00", closes_at: "22:00" } },
    ]);
    expect(orderingState(config, "customer", at("23:00"))).toMatchObject({
      open: false,
      why: "hours",
    });
    expect(orderingState(config, "stock", at("23:00"))).toEqual({ open: true });
    const paused = parsePlatform([{ key: "ordering", value: { stock_orders: false } }]);
    expect(orderingState(paused, "stock", at("12:00"))).toMatchObject({ why: "paused" });
  });
});

describe("words for the bars", () => {
  it("writes the clock the way people say it", () => {
    expect(clockLabel("21:30")).toBe("9:30 pm");
    expect(clockLabel("08:00")).toBe("8 am");
    expect(clockLabel("00:15")).toBe("12:15 am");
  });

  it("gives a changed announcement a new id, so it shows again after closing", () => {
    const one = parsePlatform([{ key: "announcement", value: { on: true, text_en: "Eid sale" } }]);
    const two = parsePlatform([{ key: "announcement", value: { on: true, text_en: "New sale" } }]);
    expect(announcementId(one)).toBe(announcementId(one));
    expect(announcementId(one)).not.toBe(announcementId(two));
    expect(announcementId(one)).toMatch(/^[\w-]+$/);
  });
});
