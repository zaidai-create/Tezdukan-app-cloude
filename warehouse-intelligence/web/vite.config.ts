/// <reference types="vite/client" />
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const here = import.meta.dirname;
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

/** The service worker needs to know the names of the built files. And the built files lie in the repository,
 *  so that a warehouse computer needs no Node: `made-from.txt` shows whether they still fit the sources. */
function finish(): Plugin {
  return {
    name: "finish",
    apply: "build",
    closeBundle() {
      const out = join(here, "dist");
      const files = walk(out).map((f) => "/" + relative(out, f)).filter((f) => f.startsWith("/assets/") && !f.endsWith(".map"));
      const sources = [...walk(join(here, "src")), ...walk(join(here, "public")), join(here, "index.html"), join(here, "package.json")].sort();
      const digest = createHash("sha256");
      for (const f of sources) digest.update(relative(here, f)).update("\0").update(readFileSync(f)).update("\0");
      const made = digest.digest("hex");
      const worker = readFileSync(join(out, "sw.js"), "utf8").replace("__FILES__", JSON.stringify(files)).replace("__MADE__", made.slice(0, 12));
      writeFileSync(join(out, "sw.js"), worker);
      writeFileSync(join(out, "made-from.txt"), made + "\n");
    },
  };
}

export default defineConfig({
  plugins: [react(), finish()],
  build: { target: "es2022", assetsInlineLimit: 0, modulePreload: { polyfill: false }, chunkSizeWarningLimit: 900 },
  server: { proxy: { "/api": { target: process.env.WI_SERVER ?? "http://127.0.0.1:8099" } } },
});
