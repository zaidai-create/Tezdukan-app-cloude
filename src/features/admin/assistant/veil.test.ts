import { describe, expect, it } from "vitest";
import { memoSchema, UnknownRef, Veil } from "./veil";

const ayesha = "11111111-1111-4111-8111-111111111111";
const madina = "22222222-2222-4222-8222-222222222222";

describe("what is packed deep", () => {
  it("hides numbers and names in lists and objects too", () => {
    const veil = new Veil();
    const id = "11111111-1111-4111-8111-111111111111";
    const ref = veil.person(id, "Ayesha Siddiqui");
    const out = veil.hideAll({
      rows: [{ title: "Call Ayesha Siddiqui", at: "+92 22 3800 1122" }],
      count: 3,
      none: null,
    });
    expect(out).toEqual({ rows: [{ title: `Call ${ref}`, at: "phone_1" }], count: 3, none: null });
    expect(veil.nameOfId(id)).toBe("Ayesha Siddiqui");
  });

  it("hides the name of a rider and a plain landline", () => {
    const veil = new Veil();
    const ref = veil.ref("rider", "11111111-1111-4111-8111-111111111111", "Waqas Ali");
    expect(veil.hide("Waqas Ali, 022 3800112")).toBe(`${ref}, phone_1`);
    expect(veil.phone("+92223800112")).toMatch(/^phone_/);
  });

  it("refuses a memo that grew beyond what we hand out", () => {
    const ids = Object.fromEntries(Array.from({ length: 401 }, (_, n) => [`shop_${n + 1}`, "x"]));
    expect(memoSchema.safeParse({ ids, names: {} }).success).toBe(false);
  });
});

describe("Veil", () => {
  it("keeps phone numbers, CNICs and emails back and puts them in again", () => {
    const veil = new Veil();
    const out = veil.hide(
      "Call 0300 1234567 or +92 300-1234567, CNIC 41303-1234567-1, a.b@mail.com, 022 2781234",
    );
    expect(out).toBe("Call phone_1 or phone_1, CNIC number_1, email_1, phone_2");
    expect(veil.show(out)).toBe(
      "Call 0300 1234567 or 0300 1234567, CNIC 41303-1234567-1, a.b@mail.com, 022 2781234",
    );
  });

  it("leaves prices, barcodes, order numbers and dates alone", () => {
    const text = "Rs 1,250, 8964000900100, TD-240001, 24/12/2026 18:30, 2001090300009";
    expect(new Veil().hide(text)).toBe(text.replace("2001090300009", "number_1"));
  });

  it("names people only by their short name", () => {
    const veil = new Veil();
    const ref = veil.person(ayesha, "Ayesha Khan", "+923000000006");
    expect(ref).toBe("person_1");
    expect(veil.hide("block ayesha khan please")).toBe("block person_1 please");
    expect(veil.show("I can block [person_1].")).toBe("I can block Ayesha Khan.");
    expect(veil.person(madina, null, "+923000000007")).toBe("person_2");
    expect(veil.show("person_2")).toBe("0300 0000007");
  });

  it("does not touch a name inside another word", () => {
    const veil = new Veil();
    veil.person(ayesha, "Ali");
    expect(veil.hide("Ali and Alia, علی")).toBe("person_1 and Alia, علی");
  });

  it("goes on where the conversation was", () => {
    const first = new Veil();
    first.ref("shop", madina, "Madina Mart");
    first.person(ayesha, "Ayesha Khan");
    first.hide("0300 1234567");
    const memo = memoSchema.parse(JSON.parse(JSON.stringify(first.memo())));
    const second = new Veil(memo);
    expect(second.find("shop_1")).toEqual({ kind: "shop", id: madina });
    expect(second.ref("shop", madina)).toBe("shop_1");
    expect(second.ref("shop", ayesha)).toBe("shop_2");
    expect(second.hide("Ayesha Khan 0300-1234567 0301 1234567")).toBe("person_1 phone_1 phone_2");
  });

  it("refuses a short name it never gave, or one of another kind", () => {
    const veil = new Veil();
    veil.ref("shop", madina, "Madina Mart");
    expect(() => veil.find("shop_7")).toThrow(UnknownRef);
    expect(() => veil.find("shop_1", "order")).toThrow(UnknownRef);
    expect(veil.find("[shop_1]", "shop").id).toBe(madina);
  });
});
