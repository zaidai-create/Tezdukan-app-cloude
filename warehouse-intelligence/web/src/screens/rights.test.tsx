import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { type Me, MeContext } from "../lib/me.tsx";

/** The server leaves out what somebody may not see: movements and stories without the right to the pictures,
 *  money without the right to money. No screen may break because of that. */
const can = { worker: ["stock.view", "receiving.count", "dispatch.load", "dispatch.close", "carton.move"], supervisor: ["stock.view", "invoice.check", "evidence.view", "dispatch.create"] };
const me = (role: "worker" | "supervisor") =>
  ({ person: { id: "p", name: "Bilal", role, badge_tag: null }, can: can[role], site: { name: "Godown", timezone: "Asia/Karachi", language: "en", work_start: "09:00", work_end: "21:00", work_days: [1] }, here: null, on: { whatsapp: false, cloud: false, push: null, recorder: false, laptop: false } }) as Me;

const line = { product_id: "a", product: "Gulab soap", label_cartons: true, pack_size: 48, cartons: 3, loose_pieces: 0, pieces: 144, in_stock: 480, damaged_pieces: 0 };
const answers: Record<string, unknown> = {
  "/api/out/1": { id: "1", code: "D-0001", state: "loading", customer: "Madina Store", created_at: "2026-12-25T10:00:00Z", lines: [line], loads: [{ code: "C-1" }], compare: [{ product_id: "a", product: "Gulab soap", wanted: 144, loaded: 96, difference: -48, pack_size: 48, label_cartons: true }] },
  "/api/in/1": { id: "1", code: "R-0001", state: "open", supplier: "Noor", opened_at: "2026-12-25T10:00:00Z", lines: [line], expected: [] },
  "/api/suppliers": [{ id: "1", name: "Noor Distribution", phone: null, active: true, last_bill: null }],
  "/api/supplier/1": { id: "1", name: "Noor Distribution", phone: null, active: true, bills: [], deliveries: [], products: [] },
};

const nothing = () => {};
beforeEach(() => {
  const place = { pathname: "/", search: "", hash: "", href: "http://localhost/", origin: "http://localhost" };
  vi.stubGlobal("window", { addEventListener: nothing, removeEventListener: nothing, location: place, matchMedia: () => ({ matches: false, addEventListener: nothing }), setTimeout });
  vi.stubGlobal("location", place);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: nothing, removeItem: nothing });
  vi.stubGlobal("document", { addEventListener: nothing, removeEventListener: nothing, visibilityState: "visible", documentElement: { dataset: {} } });
  vi.stubGlobal("fetch", async (path: string) => new Response(JSON.stringify(answers[path] ?? []), { headers: { "content-type": "application/json" } }));
});

async function shown(role: "worker" | "supervisor", path: string, what: React.ReactNode) {
  const { load } = await import("../lib/data.ts");
  await load(path);
  const page = renderToStaticMarkup(<MeContext value={me(role)}>{what}</MeContext>);
  expect(page).not.toMatch(/NaN|undefined|\bnull\b/);
  return page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

test("somebody who loads sees how much is loaded, not what the camera saw", async () => {
  const { RunningOut } = await import("./quick.tsx");
  expect(await shown("worker", "/api/out/1", <RunningOut id="1" />)).toContain("Approved 3 · loaded 2");
});

test("the pages of goods in and out open without the pictures", async () => {
  const { InScreen, OutScreen } = await import("./goods.tsx");
  expect(await shown("worker", "/api/out/1", <OutScreen id="1" />)).toContain("Madina Store");
  expect(await shown("worker", "/api/in/1", <InScreen id="1" />)).toContain("Noor");
});

test("suppliers open without money", async () => {
  const { SupplierScreen, SuppliersScreen } = await import("./office.tsx");
  expect(await shown("supervisor", "/api/suppliers", <SuppliersScreen />)).not.toContain("owe");
  expect(await shown("supervisor", "/api/supplier/1", <SupplierScreen id="1" />)).not.toContain("You owe");
});
