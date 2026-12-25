import { afterEach, expect, test, vi } from "vitest";
import { onSignedOut } from "./api.ts";
import { forget, load, refresh } from "./data.ts";

const nobody = () => new Response(JSON.stringify({ error: { code: "WI001", message: "Please sign in." } }), { status: 401, headers: { "content-type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());

test("the sign-in page asks once who is here, and not without end", async () => {
  const asked = vi.fn(async () => nobody());
  vi.stubGlobal("fetch", asked);
  const stop = onSignedOut(() => void load("/api/me"));
  await load("/api/me");
  await new Promise((r) => setTimeout(r, 30));
  expect(asked).toHaveBeenCalledTimes(1);
  // Any other page that is refused does lead back to the sign-in page.
  await load("/api/now");
  await new Promise((r) => setTimeout(r, 30));
  expect(asked.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["/api/me", "/api/now", "/api/me"]);
  stop();
});

test("a new person never sees what the last one had loaded", async () => {
  vi.stubGlobal("fetch", async () => new Response("[1]", { headers: { "content-type": "application/json" } }));
  await load("/api/stock");
  forget();
  const asked = vi.fn(async () => nobody());
  vi.stubGlobal("fetch", asked);
  refresh("/api/stock");
  expect(asked).not.toHaveBeenCalled();
});
