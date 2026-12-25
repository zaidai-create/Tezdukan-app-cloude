import { describe, expect, it } from "vitest";
import {
  buildPatch,
  changedFields,
  type FieldInput,
  type FieldSpec,
  fromLocalMoment,
  inputOf,
  isAsked,
  parseSpot,
  toInput,
  toLocalMoment,
  toValue,
} from "./fields";

const name: FieldSpec = { kind: "text", name: "name", label: "Name", required: true, max: 20 };
const fee: FieldSpec = { kind: "rupees", name: "fee_paisa", label: "Fee" };
const radius: FieldSpec = {
  kind: "number",
  name: "radius_m",
  label: "Radius",
  decimals: 1,
  scale: 1000,
  min: 0.5,
  max: 15,
};
const live: FieldSpec = { kind: "switch", name: "is_active", label: "On" };
const areas: FieldSpec = {
  kind: "many",
  name: "area_ids",
  label: "Areas",
  options: [],
  all: "Everywhere",
};
const specs = [name, fee, radius, live, areas];

const inputs = (row: Record<string, unknown>): Record<string, FieldInput> =>
  Object.fromEntries(specs.map((spec) => [spec.name, toInput(spec, row[spec.name])]));

describe("edit forms described as data", () => {
  it("shows money in rupees and distance in km", () => {
    expect(toInput(fee, 5050)).toBe("50.5");
    expect(toInput(radius, 3500)).toBe("3.5");
    expect(toInput(fee, null)).toBe("");
  });

  it("saves them back as paisa and metres", () => {
    expect(toValue(fee, "1,250")).toEqual({ ok: true, value: 125000 });
    expect(toValue(radius, "2.4")).toEqual({ ok: true, value: 2400 });
    expect(toValue(fee, "")).toEqual({ ok: true, value: null });
  });

  it("says what is wrong with a box", () => {
    expect(toValue(name, "  ")).toEqual({ ok: false, problem: "required" });
    expect(toValue(fee, "fifty")).toEqual({ ok: false, problem: "number" });
    expect(toValue(radius, "0.2")).toEqual({ ok: false, problem: "low" });
    expect(toValue(radius, "40")).toEqual({ ok: false, problem: "high" });
    expect(toValue({ kind: "phone", name: "phone", label: "" }, "12")).toEqual({
      ok: false,
      problem: "phone",
    });
    expect(toValue({ kind: "text", name: "code", label: "", code: true }, "eid 50")).toEqual({
      ok: false,
      problem: "code",
    });
  });

  it("writes coupon codes in capitals and phones in one shape", () => {
    expect(toValue({ kind: "text", name: "code", label: "", code: true }, "eid50")).toEqual({
      ok: true,
      value: "EID50",
    });
    expect(toValue({ kind: "phone", name: "phone", label: "" }, "0300 1234567")).toEqual({
      ok: true,
      value: "+923001234567",
    });
    expect(toInput({ kind: "phone", name: "phone", label: "" }, "+923001234567")).toBe(
      "0300 1234567",
    );
  });

  it("keeps a Pakistani clock", () => {
    expect(toLocalMoment("2026-12-31T19:00:00+00:00")).toBe("2027-01-01T00:00");
    expect(fromLocalMoment("2027-01-01T00:00")).toBe("2026-12-31T19:00:00.000Z");
    expect(fromLocalMoment("tomorrow")).toBeNull();
  });

  it("saves only what changed on an existing row", () => {
    const start = inputs({ name: "Clifton", fee_paisa: 5000, radius_m: 2000, is_active: true });
    const { patch, problems } = buildPatch(specs, start, { ...start, fee_paisa: "60" }, false);
    expect(patch).toEqual({ fee_paisa: 6000 });
    expect(problems).toEqual({});
  });

  it("empties a box and a list on purpose", () => {
    const start = inputs({ name: "Clifton", fee_paisa: 5000, area_ids: ["a", "b"] });
    const now = { ...start, fee_paisa: "", area_ids: [] };
    expect(buildPatch(specs, start, now, false).patch).toEqual({ fee_paisa: null, area_ids: null });
  });

  it("does not count a list as changed when only its order did", () => {
    const start = inputs({ name: "Clifton", area_ids: ["a", "b"] });
    const now = { ...start, area_ids: ["b", "a"] };
    expect(buildPatch(specs, start, now, false).patch).toEqual({});
  });

  it("asks for what a new row needs, and leaves empty boxes out", () => {
    const start = inputs({ is_active: true });
    expect(buildPatch(specs, start, start, true).problems).toEqual({ name: "required" });
    expect(buildPatch(specs, start, { ...start, name: "Saddar" }, true).patch).toEqual({
      name: "Saddar",
      is_active: true,
    });
  });
});

describe("the newer boxes", () => {
  const places = [{ value: "/shops", label: "Dukans" }];

  it("takes a place in the app or a full web address, nothing else", () => {
    const spec: FieldSpec = { kind: "link", name: "link", label: "", none: "", places };
    expect(toValue(spec, "/shops")).toEqual({ ok: true, value: "/shops" });
    expect(toValue(spec, "https://tezdukan.pk/a?b=1")).toMatchObject({ ok: true });
    expect(toValue(spec, "")).toEqual({ ok: true, value: null });
    for (const bad of ["//evil.example", "http://plain.example", "javascript:alert(1)", "shops"]) {
      expect(toValue(spec, bad)).toEqual({ ok: false, problem: "link" });
    }
  });

  it("takes only our own places where the phone's app cannot open the web", () => {
    const inApp: FieldSpec = {
      kind: "link",
      name: "link",
      label: "",
      none: "",
      places,
      inApp: true,
    };
    expect(toValue(inApp, "/shops/madina-mart")).toEqual({
      ok: true,
      value: "/shops/madina-mart",
    });
    expect(toValue(inApp, "https://example.com/offer")).toEqual({ ok: false, problem: "place" });
  });

  it("asks only for the boxes that belong to the chosen kind", () => {
    const kind: FieldSpec = {
      kind: "choice",
      name: "kind",
      label: "Type",
      required: true,
      options: [
        { value: "percent", label: "Percent" },
        { value: "amount", label: "Rupees" },
      ],
    };
    const percent: FieldSpec = {
      kind: "number",
      name: "percent",
      label: "Percent",
      min: 1,
      max: 100,
      required: true,
      when: { field: "kind", is: ["percent"] },
    };
    const amount: FieldSpec = {
      kind: "rupees",
      name: "amount_paisa",
      label: "Rupees",
      required: true,
      when: { field: "kind", is: ["amount"] },
    };
    const boxes = [kind, percent, amount];
    const chosen = { kind: "amount", percent: "10", amount_paisa: "150" };
    expect(isAsked(percent, chosen)).toBe(false);
    expect(isAsked(amount, chosen)).toBe(true);
    expect(buildPatch(boxes, {}, chosen, true)).toEqual({
      patch: { kind: "amount", amount_paisa: 15000 },
      problems: {},
    });
    // A box that is not asked for cannot be wrong either.
    expect(
      buildPatch(boxes, {}, { kind: "amount", percent: "900", amount_paisa: "" }, true).problems,
    ).toEqual({ amount_paisa: "required" });
  });

  it("reads an empty box as the number it stands for", () => {
    const least: FieldSpec = {
      kind: "rupees",
      name: "min_order_paisa",
      label: "Smallest order",
      blank: 0,
    };
    expect(toValue(least, "")).toEqual({ ok: true, value: 0 });
    expect(toValue(fee, "")).toEqual({ ok: true, value: null });
  });

  it("keeps a time of day as it was picked", () => {
    const spec: FieldSpec = { kind: "time", name: "opens_at", label: "" };
    expect(toValue(spec, "09:00")).toEqual({ ok: true, value: "09:00" });
    expect(toValue(spec, "24:00").ok).toBe(false);
  });

  it("keeps an empty set of chips as an empty list, not as nothing", () => {
    const spec: FieldSpec = { kind: "chips", name: "audiences", label: "", options: places };
    expect(toValue(spec, [])).toEqual({ ok: true, value: [] });
    expect(toValue({ ...spec, required: true }, [])).toEqual({ ok: false, problem: "required" });
  });

  it("notices when the parts of a screen change places", () => {
    const spec: FieldSpec = { kind: "sections", name: "sections", label: "", options: places };
    const saved = [
      { id: "banners", on: true },
      { id: "deals", on: false },
    ];
    const start = { sections: toInput(spec, saved) };
    expect(start.sections).toEqual(["banners", "-deals"]);
    expect(changedFields([spec], start, { sections: ["banners", "-deals"] })).toEqual([]);
    const moved = { sections: ["-deals", "banners"] };
    expect(buildPatch([spec], start, moved, false).patch).toEqual({
      sections: [
        { id: "deals", on: false },
        { id: "banners", on: true },
      ],
    });
  });

  it("writes a map pin to both of its columns", () => {
    const spec: FieldSpec = { kind: "spot", name: "lat", lng: "lng", label: "" };
    const start = { lat: inputOf(spec, { lat: 25.396, lng: 68.3578 }) };
    expect(start.lat).toBe("25.396, 68.3578");
    expect(buildPatch([spec], start, { lat: "25.4,68.33" }, false).patch).toEqual({
      lat: 25.4,
      lng: 68.33,
    });
    expect(buildPatch([spec], start, { lat: "" }, false).patch).toEqual({ lat: null, lng: null });
    expect(buildPatch([spec], start, { lat: "Qasimabad" }, false).problems).toEqual({
      lat: "spot",
    });
  });

  it("reads the pin out of an address copied from Google Maps", () => {
    const pin = { lat: 25.3969, lng: 68.3772 };
    for (const text of [
      "25.3969, 68.3772",
      "25.3969 68.3772",
      "https://www.google.com/maps?q=25.3969,68.3772",
      "https://www.google.com/maps/@25.3969,68.3772,17z",
      "https://www.google.com/maps/place/X/@25.1,68.1,17z/data=!4m6!3d25.3969!4d68.3772",
    ]) {
      expect(parseSpot(text), text).toEqual(pin);
    }
    expect(parseSpot("95.0, 68.0")).toBeNull();
    expect(parseSpot("https://maps.app.goo.gl/abc")).toBeNull();
  });
});
