import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { withSerwist } from "@serwist/turbopack";

const supabaseUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const supabaseIsLocal = ["127.0.0.1", "localhost"].includes(supabaseUrl.hostname);

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // Camera: barcode scanning and parchi photos. Microphone: Munshi voice. Geolocation: shop
  // pins, nearby dukans, rider tracking. Everything else is off.
  {
    key: "Permissions-Policy",
    value:
      "camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), browsing-topics=()",
  },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  // No page of ours may be shown inside another site, or send its forms to one.
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
];

const inDevelopment = process.env.NODE_ENV === "development";
// "https://{s}.tile.example.com/{z}/{x}/{y}.png" → "tile.example.com"
const tileHost = new URL(
  (process.env.NEXT_PUBLIC_MAP_TILE_URL || "https://tile.openstreetmap.org/")
    .replace("{s}.", "")
    .replace(/[{}]/g, ""),
).hostname;

/**
 * The control panel may only talk to this site, its database and the map: were a foreign script
 * ever to run there, it could not send what it reads anywhere. The scripts Next.js writes into the
 * page rule out a stricter `script-src` without giving up the static shell.
 */
const panelPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${inDevelopment ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `img-src 'self' data: blob: ${supabaseUrl.origin} https://${tileHost} https://*.${tileHost}`,
  `media-src 'self' data: blob: ${supabaseUrl.origin}`,
  `connect-src 'self' blob: ${supabaseUrl.origin} ${supabaseUrl.origin.replace(/^http/, "ws")}${inDevelopment ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");

const panelHeaders = [
  { key: "Content-Security-Policy", value: panelPolicy },
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    useOffline: true,
    // Tabs a shopper has just seen open at once from memory instead of flashing a skeleton
    // while the server answers again; saves and actions still refresh what they change.
    staleTimes: { dynamic: 30 },
    // Requests outside any locale (unknown files, API paths) get a branded 404.
    globalNotFound: true,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: supabaseUrl.protocol.replace(":", "") as "http" | "https",
        hostname: supabaseUrl.hostname,
        port: supabaseUrl.port,
        pathname: "/storage/v1/object/public/**",
      },
    ],
    // Local Supabase runs on 127.0.0.1; the optimizer blocks private IPs unless allowed.
    dangerouslyAllowLocalIP: supabaseIsLocal,
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Later rules win, so the panel gets its own policy.
      { source: "/admin", headers: panelHeaders },
      { source: "/admin/:path*", headers: panelHeaders },
    ];
  },
};

const withNextIntl = createNextIntlPlugin({
  requestConfig: "./src/i18n/request.ts",
  experimental: {
    createMessagesDeclaration: "./messages/en.json",
  },
});

export default withSerwist(withNextIntl(nextConfig));
