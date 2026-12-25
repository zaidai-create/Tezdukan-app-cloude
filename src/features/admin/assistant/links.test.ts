import { describe, expect, it } from "vitest";
import { ideasFor } from "./ideas";
import { placesFor, recordHref, recordOf } from "./links";

const id = "33333333-3333-4333-8333-333333333333";

describe("where Tez points", () => {
  it("knows the record of a page, and the page of a record", () => {
    for (const path of [
      `/admin/shops/${id}`,
      `/admin/users/${id}`,
      `/admin/orders/customer/${id}`,
      `/admin/orders/b2b/${id}`,
      `/admin/crm/${id}`,
      `/admin/riders/${id}`,
    ]) {
      const record = recordOf(path);
      expect(record && recordHref(record.kind, record.id)).toBe(path);
    }
    expect(recordOf("/admin/crm/upload")).toBeNull();
    expect(recordOf("/admin/shops")).toBeNull();
    expect(recordOf("/admin/orders")).toBeNull();
  });

  it("offers only the pages of a person's desks, each once", () => {
    const crm = placesFor(["crm"]).map((place) => place.id);
    expect(crm).toContain("crm");
    expect(crm).not.toContain("money");
    expect(crm).not.toContain("team");
    const all = placesFor([
      "people",
      "orders",
      "delivery",
      "catalog",
      "growth",
      "crm",
      "control",
      "support",
      "money",
      "team",
    ]);
    expect(new Set(all.map((place) => place.id)).size).toBe(all.length);
  });

  it("starts with what the open page is about", () => {
    expect(ideasFor(`/admin/shops/${id}`, ["people"])[0]).toBe("about.shop");
    expect(ideasFor("/admin/crm", ["crm"])).toEqual(["waiting", "leads"]);
  });
});
