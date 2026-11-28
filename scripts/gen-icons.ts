/**
 * Generates the favicon, the PWA and Apple icons and the Android launcher icons from the logo
 * artwork in `src/lib/brand/logo-art.ts`: `pnpm exec tsx scripts/gen-icons.ts`. Renders in
 * headless Chromium so the PNGs match the in-app mark exactly.
 */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { iconPaint, iconTile, mark, markMarkup, tileLayout } from "../src/lib/brand/logo-art";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "public", "icons");
const androidRes = path.join(root, "android", "app", "src", "main", "res");

/** The tile's gradients and the mark's soft drop shadow, sized for a tile `size` units wide. */
function tileDefs(size: number) {
  const stops = iconTile.background
    .map((stop) => `<stop offset="${stop.offset}" stop-color="${stop.color}"/>`)
    .join("");
  const { color, cx, cy, r, opacity } = iconTile.light;
  return (
    `<linearGradient id="tile-bg" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient>` +
    `<radialGradient id="tile-light" cx="${cx}" cy="${cy}" r="${r}">` +
    `<stop offset="0" stop-color="${color}" stop-opacity="${opacity}"/>` +
    `<stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>` +
    `<filter id="mark-shadow" x="-20%" y="-20%" width="140%" height="140%">` +
    `<feDropShadow dx="0" dy="${(size * 0.014).toFixed(1)}" stdDeviation="${(size * 0.017).toFixed(1)}" flood-color="#000000" flood-opacity="0.32"/>` +
    `</filter>`
  );
}

/**
 * The white mark on the green tile. `rounded: false` gives a full-bleed square for platforms
 * that apply their own mask (Android maskable, iOS); `background: false` leaves only the mark,
 * for the foreground layer of an Android adaptive icon.
 */
function tileSvg({
  fraction,
  lift,
  rounded = false,
  background = true,
  shadow = true,
}: {
  fraction: number;
  lift: number;
  rounded?: boolean;
  background?: boolean;
  shadow?: boolean;
}) {
  const t = tileLayout(fraction, lift);
  const corner = rounded ? ` rx="${t.radius}"` : "";
  const tile = background
    ? `<rect width="${t.size}" height="${t.size}"${corner} fill="url(#tile-bg)"/>` +
      `<rect width="${t.size}" height="${t.size}"${corner} fill="url(#tile-light)"/>`
    : "";
  const art = `<g transform="translate(${t.x} ${t.y})">${markMarkup("td", iconPaint)}</g>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t.size} ${t.size}">` +
    `<defs>${tileDefs(t.size)}</defs>${tile}${shadow ? `<g filter="url(#mark-shadow)">${art}</g>` : art}</svg>`
  );
}

/** Only the tile, no mark: the background layer of an Android adaptive icon. */
function backgroundSvg() {
  const size = 108;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><defs>${tileDefs(size)}</defs>` +
    `<rect width="${size}" height="${size}" fill="url(#tile-bg)"/><rect width="${size}" height="${size}" fill="url(#tile-light)"/></svg>`
  );
}

/** Android density buckets and their scale against 1 dp. */
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 } as const;

// The mark's farthest point from its centre, as a share of its width: what must stay inside a
// launcher's circular mask.
const reach = Math.hypot(mark.width / 2, mark.height / 2) / mark.width;

async function main() {
  await mkdir(outDir, { recursive: true });

  // Browser tabs are tiny: the favicon trims the padding and skips the shadow.
  await writeFile(
    path.join(outDir, "favicon.svg"),
    `${tileSvg({ fraction: 0.8, lift: 0.012, rounded: true, shadow: false })}\n`,
  );
  console.log("wrote favicon.svg");

  const browser = await chromium.launch();
  const page = await browser.newPage();

  async function render(file: string, size: number, svg: string) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`,
    );
    await mkdir(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, omitBackground: true });
    console.log(`wrote ${path.relative(root, file)}`);
  }

  // "any": the rounded tile with transparent corners, as in the app.
  const anyIcon = tileSvg({ fraction: 0.66, lift: 0.012, rounded: true });
  await render(path.join(outDir, "icon-192.png"), 192, anyIcon);
  await render(path.join(outDir, "icon-512.png"), 512, anyIcon);

  // Maskable: launchers crop to as little as the centre circle of 80% diameter.
  const maskable = Math.min(0.66, 0.4 / reach - 0.02);
  await render(
    path.join(outDir, "icon-maskable-512.png"),
    512,
    tileSvg({ fraction: maskable, lift: 0 }),
  );
  // iOS rounds the corners itself.
  await render(
    path.join(outDir, "apple-touch-icon.png"),
    180,
    tileSvg({ fraction: 0.66, lift: 0.012 }),
  );

  // Android adaptive icon: a 108 dp background and foreground, of which a 72 dp square shows
  // and only a 66 dp circle is safe. The mark takes the same share of the visible 72 dp as it
  // does of the PWA tile.
  const foreground = (0.66 * 72) / 108;
  if (foreground * reach > 33 / 108) throw new Error("the mark would leave the safe zone");
  for (const [bucket, scale] of Object.entries(densities)) {
    const dir = path.join(androidRes, `mipmap-${bucket}`);
    await render(path.join(dir, "ic_launcher_background.png"), 108 * scale, backgroundSvg());
    await render(
      path.join(dir, "ic_launcher_foreground.png"),
      108 * scale,
      tileSvg({ fraction: foreground, lift: 0.008, background: false }),
    );
    // Before Android 8 there are no adaptive icons: the rounded tile itself.
    await render(path.join(dir, "ic_launcher.png"), 48 * scale, anyIcon);
  }

  await browser.close();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
