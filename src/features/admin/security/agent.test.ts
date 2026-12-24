import { describe, expect, it } from "vitest";
import { readAgent } from "./agent";

describe("readAgent", () => {
  it("names the browser and the system", () => {
    expect(
      readAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
      ),
    ).toEqual({ browser: "Edge", system: "Windows", phone: false });
    expect(
      readAgent(
        "Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
      ),
    ).toEqual({ browser: "Chrome", system: "Android", phone: true });
    expect(
      readAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toEqual({ browser: "Safari", system: "iPhone", phone: true });
  });

  it("knows nothing about nothing", () => {
    expect(readAgent(null)).toEqual({ browser: null, system: null, phone: false });
  });
});
