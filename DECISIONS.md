# Decisions

Choices made while building, so nobody has to rediscover why. Newest at the bottom of each
section. Format: **decision** — reason (date).

## Platform and tooling

- **Next.js 16.4 with Cache Components and Partial Prefetching enabled** — 16.4 recommends it
  for every new app (create-next-app enables it by default). Static shells + streamed user
  data give instant navigations and skeleton-first loading, which is what the spec asks for.
  Session reads sit behind `<Suspense>`. (2026-10-25)
- **`experimental.useOffline` enabled** — soft navigations and Server Actions wait for the
  network instead of throwing, which suits shops on unreliable 4G. Serwist still handles full
  offline loads. (2026-10-25)
- **TypeScript 6.0, not 7.0** — TypeScript 7 (native) is the latest release, but
  `typescript-eslint` (used by `eslint-config-next`) supports only `<6.1`. 6.0.3 typechecks and
  builds cleanly with Next 16.4. Revisit when typescript-eslint supports 7. (2026-10-25)
- **ESLint 9 (flat config), not 10** — matches the Next 16.4 template; several React lint
  plugins have not declared ESLint 10 support yet. `next lint` no longer exists; we run
  `eslint` directly. (2026-10-25)
- **Tailwind CSS v4 via `@tailwindcss/turbopack`** — the loader the Next 16.4 template uses; no
  PostCSS config needed. (2026-10-25)
- **pnpm** as the package manager (spec uses `pnpm seed:reset`). (2026-10-25)
- **`src/` directory** with `@/*` imports — keeps config files and app code apart. The spec's
  `components/ui`, `lib/ai`, `lib/integrations` live under `src/`. (2026-10-25)
- **`@playwright/test` pinned to 1.63.0** — matches the Chromium build preinstalled in the cloud
  build container (1.64 would need a different browser revision). CI installs matching browsers
  with `pnpm exec playwright install chromium`. (2026-10-25)
- **shadcn/ui CLI v4, `radix-nova` style, RTL enabled** — Radix primitives per the spec; the
  generated components are rewritten to TezDukan tokens (sizes, radius, colours) rather than
  used as-is. shadcn's `cn` package replaces `clsx` + `tailwind-merge`. (2026-10-25)
- **Brand rules enforced by ESLint** — custom rules reject emoji, hex colours and Tailwind palette
  classes in components, and `react/jsx-no-literals` rejects hard-coded UI text. (2026-10-25)
- **Code graph with graphify, built locally and not committed** — `graphify-out/graph.json`
  maps the code (tree-sitter, no LLM) so Claude can query where things live instead of
  grepping. It is 8 MB and rewritten on every build, while a fresh build takes about 8 s, so
  `graphify-out/` is gitignored and rebuilt with `pnpm graph`. `GRAPHIFY_BACKEND=none` keeps
  docs from being sent to an LLM. The CLI is pinned (`pnpm graph:install`). (2026-11-06)

## Internationalisation

- **next-intl with a `[locale]` segment and `localePrefix: 'never'`** — the locale lives in the
  `NEXT_LOCALE` cookie (1 year) and the proxy rewrites internally, so URLs stay clean
  (`/dukan/manage/pos`) while pages can still be statically rendered per locale via
  `next/root-params`. Links shared on WhatsApp open in the recipient's own language. Switching
  language updates the cookie and refreshes in place (no full reload). (2026-10-25)
- **Locale codes: `en`, `ur`, `ur-Latn` (Roman Urdu), `sd`** — valid BCP 47 tags so `Intl`
  APIs work. `sd` is configured (RTL, falls back to Urdu strings) but hidden from the language
  picker until translations are reviewed (feature flag `sindhi_ui`). English is the default; the
  first-run screen asks for a language. (2026-10-25)
- **Prices stay `Rs 1,250` with Latin digits in every locale** — the spec fixes the format, and
  Pakistani shopkeepers read prices in Latin digits even in Urdu UI. (2026-10-25)

## Design

- **The owner's logo is the brand source; it was traced to vectors** — the official artwork
  (`docs/brand/tezdukan-logo.png`) was traced into SVG paths per colour layer and kept in one
  module, `src/lib/brand/logo-art.ts`, which feeds the in-app logo and `scripts/gen-icons.ts`
  (favicon, PWA and Apple icons). Vector exports of the full lockup and the mark sit next to the
  original. The mark keeps the logo's own colours, flat mint plus its two shaded gradients (the
  flag's fold and the awning) when it sits bare on black surfaces. The lettering is traced too, so the wordmark matches
  the logo without loading another font weight. On light surfaces "Dukan" uses a deeper shade
  of the logo's mint (`--wordmark-dukan`, 3.5:1 on white); the logo's own mint is 1.7:1 there.
  Brand artwork is not mirrored in RTL. (2026-10-26)
- **The app icon is the mark in white on a brand-green tile** — the earlier icon (mint mark on
  black) blended into dark wallpapers and the black icons around it, and its mint thinned out
  at 32 px. The tile is the brand green (`#159A65` to `#0B5D3B` to `#063422`, lit from the
  top-left) with the mark in white and the awning in its own amber and orange; the mark has a
  soft drop shadow. The same tile is the in-app `LogoMark`, the favicon, the PWA, Apple and
  maskable icons and the Android adaptive icon (background and foreground layers), all made by
  `scripts/gen-icons.ts` from `iconPaint` and `iconTile` in `logo-art.ts`. The mark takes 66%
  of the tile, less on the maskable and adaptive icons so it stays inside the launcher's safe
  circle; the script refuses to write an adaptive icon that would leave it. (2026-11-28)
- **ADD sits below a tile's photo, never on it** — on a three-across phone grid the ADD pill and
  the stepper covered a third of the photo (the owner's feedback). The control is now the last
  line of the tile, full width and pushed to the bottom (`mt-auto`), so buttons line up across a
  row; names clamp to two lines. (2026-11-28)
- **"Often bought together" is honest about its data** — pairs come from real baskets (cancelled
  and rejected ones excluded), need two baskets before they count, and are offered only from the
  same dukan so they arrive in one delivery. Without such pairs the row is titled "Add to the
  same delivery" and shows the dukan's best sellers from other aisles, and the one-tap bundle is
  hidden. (2026-11-28)
- **The poster intro shows once per phone; later openings get a short splash** — the owner
  compared opening TezDukan with Foran: our 2.6-second intro played on every launch (a phone
  starts a new session each time), so it was the slowest part of opening the app. The intro now
  shows the first time only (`td-launch-intro` in localStorage). Later launches show the brand
  splash (icon, wordmark, tagline on the icon's green) that leaves 650 ms after the app is live.
  The manifest's `background_color` is the icon green so the phone's own splash flows into it.
  (2026-11-28)
- **Home aisles are colour bands, plus one row for the hour** — each category shelf on home is
  a full-width band in the category's tint (not a card, so tiles never sit in a card inside a
  card), and one row picks aisles for the hour in Asia/Karachi (morning, lunch, evening, night).
  (2026-11-28)
- **No generated images, anywhere** — the owner asked for real product photos only. Seed
  categories, banners and products use real pack photos (Open Food Facts family, CC BY-SA 3.0,
  listed in `scripts/seed-images/products/CREDITS.md`); a product without one shows its category
  icon and brand name. Banners and category spotlights show the photo whole on a white card
  (`object-contain`), the way product photos are shown everywhere else. (2026-11-28)
- **The `rtl:`/`ltr:` variants follow the `dir` attribute only** — Tailwind's default `rtl:`
  also matches `:lang(ur)`, which includes `ur-Latn`, so Roman Urdu (left to right) got mirrored
  chevrons. `globals.css` redefines both variants. (2026-11-28)
- **The awning motif uses the logo's amber and orange stripes**, with the orange stripes hanging
  shorter as they do in the logo. Earlier builds used amber and white. (2026-10-26)
- **Spec brand colours stay; AA-safe shades are derived for text and fills** — white on the spec
  green `#0A8F5A` is 4.13:1, below AA for body text. Filled buttons in light mode use `--action`
  (`#07704A`, 6.1:1), and `--danger-ink`, `--awning-ink` and `--border-strong` (3:1 non-text)
  cover the other gaps. In dark mode, text on mint and amber fills is dark. The brand tokens
  themselves are unchanged. (2026-10-25)
- **Theme from a `td_theme` cookie applied by a tiny inline script, without next-themes** — the
  root layout stays static under Cache Components (no request read on the server), the first
  paint already has the right theme, and the preference syncs to the profile. Light is the
  default; "Match device" is an option. (2026-10-25)
- **Bottom sheet built on Radix Dialog with Motion** — Radix gives focus trapping, Escape and
  ARIA, matching every other dialog; Motion, already used for the cart spring, gives the sheet
  spring and drag-to-dismiss. Dragging starts only from the handle, so long lists inside a sheet
  scroll normally. (2026-10-25)

- **The auth screens are a shopfront** — on phones, a black signboard carries the logo, the
  awning hangs below it and the form sits underneath like the counter; on desktop the signboard
  is a side panel with what TezDukan does. The logo assembles itself once per page load: the
  cart rolls in trailing its speed lines, the flag curls, the awning drops into place, then the
  wordmark and tagline rise. The lockup is never mirrored; in RTL it sits at the start.
  (2026-10-26)
- **Brand moments in CSS, interactions in Motion** — the logo reveal and entrance rises are CSS
  keyframes, so they play on first paint without waiting for JavaScript and cost almost nothing
  on low-end phones. Interactive motion (the sliding language pill, sheets, the cart) uses
  Motion under `MotionConfig reducedMotion="user"`. With reduced motion, the CSS block zeroes
  durations and delays, so everything appears finished. (2026-10-26)
- **The theme boot script is rendered only in the server HTML** (`ServerOnlyScript`).
  `next/script` with `beforeInteractive` defers inline code until after Next's bootstrap, which
  would flash white in dark mode. A plain `<script>` is re-created inert, with a React warning,
  when switching language re-renders the root layout. (2026-10-26)
- **Phone numbers format as they are typed** ("0300 1234567"), a pasted +92/0092 is
  understood, and a check appears once the number is complete. The cursor stays after the
  digit just typed. (2026-10-26)

- **The owner's Stitch design system is the visual reference** (`docs/design/stitch/`): deep
  emerald `#0B5D3B` for actions (white text 8:1, so no separate AA shade is needed), saffron
  for offers and speed, coral red `#E11D48` for urgency, a warm canvas and a deep pine dark
  mode. The logo keeps its own mint and awning colours. Depth follows Apple's layered style:
  brand-tinted ambient shadows, top-lit filled controls and larger, softer corners (12/18/22/28
  px). It replaces the spec's first palette (`#0A8F5A`). (2026-10-28)
- **Frosted material only on bars** — the nav dock and sticky headers blur what scrolls under
  them; cards stay solid. Without backdrop-filter support, or with "reduce transparency", the
  bars fall back to a solid surface. (2026-10-28)
## App shell

- **Each role has its own account page** (`/dukan/account`, `/rider/account`, …) so the page
  keeps that role's navigation; `accountPath(role)` builds the link. (2026-10-25)
- **The mobile tab bar is a floating dock, as in the owner's reference picture** — a frosted
  capsule above the screen edge; the current tab is a filled pill with icon and label that
  slides between tabs on a spring, and the other tabs show icons only (labels stay for screen
  readers and as tooltips). Munshi moved from a raised centre mic to a "Munshi" button in the
  mobile header (tap to open, hold to talk), so the dock keeps five plain tabs. (2026-10-28)
- **Navigation lists only routes that exist** — each phase adds its items as its screens ship,
  so there is never a link to an unbuilt page. (2026-10-25)
- **Munshi before Phase 5** — the mic button, sheet, voice capture and the Ctrl+K hand-off all
  work. `/api/munshi` answers 503 `ai_not_configured` when no AI key is set (the sheet shows a
  labelled Sandbox notice) and `agent_unavailable` until the agent ships in Phase 5. It never
  pretends to answer. (2026-10-25)

- **Signing out ends this device's session only** (`signOut({ scope: "local" })`). Signing out
  on the shop's shared phone must not end the owner's session on their own phone. (2026-10-26)
- **Sign-in language: the device's choice wins, otherwise the profile's** — a language picked on
  the sign-in screen is saved to the profile; a device that never chose adopts the profile's
  language, so a returning user on a new phone gets their own language. (2026-10-26)
- **Demo users start in their own role** — the seed sets each demo profile's active context
  (admin, dukandar, distributor, booker, rider), so a demo opens on that role's home. The two
  multi-role users start as customers; parallel end-to-end runs use one each. (2026-10-26)

- **Forms that carry a password or phone number use `method="post"`** — a tap before hydration
  falls back to a native submit, and a GET would put the password in the URL, browser history and
  server logs. A POST to the page just renders it again. (2026-10-26)
- **In the command palette, pages outrank "Ask Munshi"** — Munshi is always offered, last, so
  Enter opens a matching page and only a question (nothing matches) goes to Munshi.
  (2026-10-26)

- **Product detail is a bottom sheet over the page being browsed**, opened from any card and
  filled by the `product_detail` RPC, rather than an intercepting route: the dukandar never
  loses their place in a long list, and one sheet serves home, search and categories. A
  shareable product page can follow when WhatsApp sharing lands. (2026-10-28)
- **Cart changes go straight from the browser to `set_cart_item`**, one at a time per cart
  (TanStack Query mutation scope), with the step shown at once and the newest server answer
  winning. A removed line gets an Undo toast. Pages hand their server-read cart to the client
  cache, so steppers and the cart bar are right on first paint. (2026-10-28)
- **Urdu screens show Urdu product names** (from `name_ur`), with dates, times and codes kept
  left to right inside Urdu sentences by Unicode isolates. (2026-10-28)
- **Ordering journeys in tests use a fresh dukan per run** (`createDukandar` in
  `e2e/support/admin.ts`), so parallel viewports never share a cart; orders they place are
  cancelled and stay, like any financial record. (2026-10-28)

## Offline and PWA

- **The service worker is bundled at build time** — `/serwist/sw.js` is a prerendered route
  (`generateStaticParams` plus a `'use cache'` function, since Cache Components drops
  `dynamic = 'force-static'`). Otherwise the first request after each serverless cold start
  would run esbuild and scan a build folder that is not deployed with the function. Unknown
  file names return 404. (2026-10-26)
- **Our own runtime caching rules instead of Serwist's `defaultCache`** — `defaultCache` is
  built against a second copy of `serwist` (pnpm resolves its `browserslist` peer
  differently), so its strategies failed the `instanceof` check that attaches the offline
  fallback, and offline navigations errored. Our rules: API routes are network-only; pages and
  RSC payloads are network-first with a 10 s timeout and a week of copies; build assets and
  fonts are cache-first; images are stale-while-revalidate. (2026-10-26)
- **Signing out clears the cached screens** (`pages`, `pages-rsc`) so the next person on a
  shared shop phone cannot open the previous account's pages offline. (2026-10-26)
- **Offline copy only promises what works today** — "recent pages can still be viewed". The
  "saved and will sync" wording arrives with the offline queues (cart, POS bills, khata).
  (2026-10-26)

## Backend

- **Customer first; becoming a business is an Account option** (owner's call) — every
  sign-in lands on the shopping app; "Become a shopkeeper / distributor" in Account registers
  through `register_shop` / `register_organization`. The `auto_approve_registrations` flag (on
  for the test site, off by default and in every pgTAP test) approves them in a before-insert
  trigger, so admin approval is one switch away. (2026-11-02)
- **The opening ad is part of the static shell, not a separate screen** (owner's call,
  2026-11-12) — it paints with the first byte of HTML, so it covers the load instead of adding
  to it. A boot script hides it on reloads in the same tab; it is marked seen only after it
  fades, because React runs effects twice in development. Automated browsers skip it unless
  the address has `?launchAd=1`, so scripted checks see the app. The Android splash is the
  same picture, rendered from the page, fitted with `FIT_CENTER` in `LauncherActivity`.
- **A missing item changes the order, and the old line moves to `customer_order_changes`**
  (2026-11-12) — deleting the line from `customer_order_items` (after logging it) keeps every
  report, stock movement, "Buy again" and rating reading only what is really in the order,
  without filtering a flag in each of them. Replacements must be the same category and cost
  the same or less (the customer's promise at checkout); the delivery fee never goes up. The
  choice is a required sixth argument of a new `place_customer_order` overload so a call
  always matches exactly one function on the hosted database, where old signatures stay.
- **The admin website is the same app on its own host** (owner's call, 2026-11-12) — a host
  whose first label is "admin" or ends in "-admin" (`isAdminHost`) sends `/` and the sign-in
  pages to `/admin`, so one deployment serves both and nothing is duplicated; RLS and the
  admin RPCs still decide what an account can see. The admin shell is desktop-first (sidebar,
  top bar, menu sheet on phones), and lists become tables at `lg`. Column classes live in
  `features/admin/components/columns.ts`: a server page that imports a plain value from a
  "use client" file gets a client reference instead of the string.
- **Registration needs the owner's CNIC and a photo of the place; the team approves** (owner's
  call, 2026-11-12) — like the B2B apps shopkeepers already use. `apply_for_dukan` /
  `apply_for_distributor` create the business and its `registration_documents` row in one
  transaction, so nothing waits for review without documents. A document path must be in the
  caller's own folder of the private `kyc-documents` bucket and exist in `storage.objects`, so a
  person cannot point at someone else's CNIC. The documents table is readable only by the
  sender and platform staff, and admins see the photos through signed links that expire in 10
  minutes (never through the image optimiser, which would keep a copy). The auto-approve flag is
  turned off; the switch stays in the admin panel for testing.
- **Customer orders go to the dukan on WhatsApp for now** — the cart is kept on the phone and
  each dukan's bill (fee, free-delivery threshold, minimum order) comes from its storefront
  settings; the message lists items, totals, name and address. In-app customer orders, with a
  dukandar inbox, come with the customer-orders phase. Storefront reads go through definer
  functions because RLS keeps inventory private to the dukan. (2026-11-02)
- **Hosting: Vercel project `tezdukan` (team tezduakan), functions in Mumbai (`bom1`)** —
  next to the Supabase project (ap-south-1). From Washington (the default) every page paid
  several cross-world database round trips; in Mumbai the dukan home loads in about half a
  second warm. Deployed with the Vercel CLI while GitHub pushes are blocked. (2026-11-02)
- **The hosted project is reused, wiped and set up over the Management API** — the owner
  chose to keep `vgdwsisihixwsuuikhvp` and drop the old app's data (done: no tables, users or
  files remain). `pnpm hosted:setup` applies the migrations over HTTPS
  (`/database/query`, one transaction per file, recorded under the file's version so the
  CLI agrees later), sets Auth like `config.toml`, and with `--seed` loads the demo. HTTPS
  because cloud sandboxes and some networks block direct Postgres connections. (2026-10-29)
- **Big orders and first orders are confirmed by phone before they ship** — set at insert by
  a trigger (`confirm_above_paisa`, default Rs 20,000). The distributor ticks "confirmed on
  the phone" or asks the dukan to confirm in the app; dispatch refuses until one happens.
  Delivery needs the dukan's code, and posts the invoice, ledger and cash in one RPC.
  (2026-10-29)
- **Chat lives in Postgres, not WhatsApp** — conversations and messages with RLS and
  Realtime, so support and order context stay in the app. WhatsApp and phone stay one tap
  away (`wa.me`, `tel:`) for shopkeepers who prefer them. (2026-10-29)
- **Push goes through the outbox** — a notification row queues a `push` message only when the
  user has a subscription; actions flush it with `after()` and `/api/push/flush` (cron,
  `CRON_SECRET`) catches the rest. With no live subscription left the message is cancelled,
  not marked sent. Without VAPID keys the Sandbox sender records it. (2026-10-29)
- **Munshi drafts products with structured output, and has a parser fallback** — the agent
  model returns a JSON-schema draft from a line or a photo; without a key, a rule-based parser
  reads the common shorthand ("rate 1750, MRP 1950, carton 12", "12 wala dabba") and the UI
  says Sandbox. The distributor always reviews before saving. (2026-10-29)
- **Develop against a local Supabase stack (Docker) — the existing hosted project is not
  touched.** The connected project (`zaidai-create's Project`, ap-south-1) contains the
  previous TezDukan app's schema and data (profiles, shops, products, orders…) whose table
  names clash with this schema. Choosing between a new free project and retiring the old schema
  is left to the owner before deployment (PLAN §12). Supabase images are pulled from Docker Hub
  because the default registry rate-limits this environment. (2026-10-25)
- **Platform roles in `user_roles`; app contexts derived from memberships** — Dukandar comes from
  `shop_staff`, Distributor/Booker/Rider from `org_members`, admin/support from `user_roles`.
  One source of truth per relationship, so approvals and removals can never leave a stale role
  behind. `my_role_contexts()` builds the switcher list. (2026-10-25)
- **Active context on `profiles` + `td_ctx` cookie** — the profile follows the user across
  devices; the cookie lets the proxy route without a DB round trip. (2026-10-25)
- **Phone + password via Supabase Auth with phone confirmations; SMS through the Send SMS Hook
  into `message_outbox`** — Supabase handles OTP generation, expiry and rate limits; our adapter
  only delivers. In Sandbox (no provider keys) the OTP screen shows a labelled Sandbox panel with
  the code, so the flow is identical to production. (2026-10-25)
- **Customers must sign in before the home feed; dukan storefront pages (`/s/[slug]`) are
  public** — the spec's customer flow is sign in → location → home, but QR posters at the
  counter must open the shop page directly; sign-in is asked at add-to-cart. (2026-10-25)
- **Double-entry ledger with `ledger_accounts` + balanced journals** — gives correct balances,
  statements, aging and a simple P&L from one structure. The dukandar's distributor ledger reads
  the distributor's receivable account for that shop (single source of truth). Entries are never
  edited; corrections are reversals. (2026-10-25)
- **PostGIS for locations** — nearby dukans, delivery radius, zones as polygons, route grouping
  and the area heatmap are all spatial queries; Supabase ships PostGIS. (2026-10-25)
- **Public reads through `security definer` RPCs** — storefront and nearby-dukan queries must
  never expose cost prices, phone numbers or owner details; RPCs return explicit safe columns
  while base tables stay member-only. (2026-10-25)
- **One pricing path for the cart and the order** — `private.price_cart` prices the cart
  (tier, then area, then trade price; schemes; delivery fee; minimums; credit) and returns the
  cart summary; `place_order` orders exactly that summary and snapshots it. What the dukandar
  sees is what is ordered, and scheme maths lives in one SQL function. (2026-10-28)
- **Stock is enforced per distributor** (`settings.enforce_stock`, default true): a distributor
  that keeps stock records blocks orders beyond stock; one that allows backorders (Indus
  Traders in the seed) still shows "out of stock" but accepts the order. A distributor with no
  stock records at all counts everything as in stock. (2026-10-28)
- **Next-day delivery slots** — two-hour windows 10:00-18:00 on the distributor's delivery
  days, from tomorrow (or the day after past its cutoff). Same-day quick delivery belongs to the
  customer app in Phase 4. (2026-10-28)
- **A first order opens a retailer account with zero credit** — the distributor sees the shop
  in its retailer list straight away; credit stays its own decision (credit.manage). Bookers
  only see and order from their own distributor. (2026-10-28)
- **Order numbers `TD-000123` from one platform-wide counter** — short enough to read out on
  the phone, unique across distributors. The seed's history uses TD-000101..108 and moves the
  counter past them. (2026-10-28)
- **Product photos for the demo come from the owner's Stitch designs** — cropped WebP files in
  `scripts/seed-images/`, uploaded to the `product-images` bucket under `seed/` by `pnpm seed`.
  Real distributor photos replace them later. (2026-10-28)
- **More photos from Open Food Facts, only when clean and correct** — 27 front-of-pack photos
  were found on Open Food / Beauty Facts (CC BY-SA 3.0); only the 10 that show the right product
  clearly were kept (others were the wrong pack, a back label, a hand or a dark shelf). They are
  credited in `scripts/seed-images/products/CREDITS.md` and on the Terms page. A product with no
  photo shows its category icon and brand name, never initials. (2026-11-04)
- **Name snapshots on cross-tenant records** (`placed_by_name`, `changed_by_name`) — a
  distributor needs to see who placed an order without read access to other tenants' profiles.
  (2026-10-25)
- **`seed_registry` tracks seeded rows** — `pnpm seed:reset` deletes exactly those, in reverse
  dependency order, leaving real data untouched. (2026-10-25)
- **uuid v4 (`gen_random_uuid()`) primary keys** — Postgres 17 has no built-in uuidv7.
  Client-generated UUIDs make offline writes idempotent. (2026-10-25)

## AI

- **Munshi runs on Google's official Gemini API with a free AI Studio key** — one
  `GEMINI_API_KEY` powers Munshi, voice-to-text and (later) the support assistant. We do not use
  "web to API" tools that drive the consumer Gemini website with a person's login cookies: they
  break Google's terms, can get the owner's Google account blocked, and stop working without
  notice. (2026-11-03)
- **A list of models, tried in order** — the free tier's newest models are often overloaded
  (HTTP 503) or slow, so `GEMINI_MODEL_AGENT` is a comma-separated list (default
  `gemini-3.5-flash`, then the lite models, then the newest flash); a busy, rate-limited,
  retired or slow model falls through to the next, within about 40 seconds. When all are busy
  Munshi says so plainly. Paid billing on the AI Studio project removes most of this. (2026-11-03)
- **Munshi acts with the person's own session** — every tool calls the same RLS-protected
  queries and RPCs as the screens, so the model can never read or change more than the person
  could by hand. Writes (price, stock, adding products) are done when asked and reported back
  exactly. (2026-11-03)
- **Replies are plain text** — the app shows short sentences, not markdown; a read-aloud
  button helps people who read slowly. (2026-11-03)
- **The assistant is called Tez** — the owner renamed Munshi to Tez (2026-11-04). Every name
  people see (messages, the system prompt, the store listing) says Tez; code keeps the
  `munshi` identifiers and the `/api/munshi` route so nothing else has to move.
- **Minimal thinking** — measured on the free tier: `gemini-3.5-flash` answers a short
  question in about 1.2 s with `thinkingLevel: minimal` and 3.2 s with `low`, and a question
  that needs a tool takes two or three answers. `GEMINI_THINKING` (default `minimal`) can raise
  it later. Tool calls in one step run in parallel. (2026-11-04)
- **No FreeLLMAPI** — the owner suggested github.com/tashfeenahmed/freellmapi for keys. It holds
  no keys: it is a self-hosted router where you add your own key for each provider's free tier,
  and its own disclaimer says it is for personal experiments, not production. A Play Store app
  stays on one official API it is allowed to use (Gemini). A faster provider such as Groq can be
  added later with the owner's own key. (2026-11-04)
- **Tez can fill a shopper's cart** — `add_to_cart` only accepts products that a search in the
  same turn returned, and the phone adds them to its own cart (the cart lives on the device).
  The shopper still reviews the cart and places the order. (2026-11-04)

## Online dukan

- **A dukan goes online by its own choice, with products to sell** — `update_shop_storefront`
  refuses to go online with no product in stock, so customers never meet an empty dukan. Until
  2026-11-04 nothing in the app could switch a dukan online, which left every new dukan telling
  customers "doesn't take online orders"; Home and Products now show a one-tap Go online card
  while a dukan is offline.
- **The hosted Auth site URL is the live app** — `scripts/hosted-setup.ts` defaulted `SITE_URL`
  to localhost, which sent Google sign-in on phones to "localhost refused to connect". The
  default is now https://tezdukan.vercel.app, with localhost only in the redirect allow-list.
  (2026-11-04)

## Delivery areas and location

- **A dukan is shown only where it delivers** — `private.delivers_to` checks the shopper's
  point against the dukan's pin and `delivery_radius_m` (or `serves_all_city`). Dukandars choose
  1 to 5 km (the spec's mohalla range); admins can set up to 15 km or the whole city. Orders are
  checked again before they are placed. (2026-11-05)
- **The shopper's point lives in a cookie** (`td_loc`), set by the phone from GPS, a saved
  address or an area centre, so server-rendered screens can filter without asking every time.
  Without it, the default saved address with a map point is used; otherwise the app asks before
  showing any dukan. (2026-11-05)
- **Location through Chrome, not delegation** — 0.1.5 added androidbrowserhelper's location
  delegation; on the owner's phone it never returned a position ("Could not find your
  location") while 0.1.4 had worked, so 0.1.6 removes it and Chrome answers the site's location
  requests again. The site also falls back from GPS to the network position. (2026-11-05)
- **Dukandar photos in their own folders** — product photos go to product-images under
  shop/<shop_id>/ (inventory staff), logo and banner to shop-media under shop/<shop_id>/;
  update_shop_profile only accepts paths in the dukan's own folder. Photos are resized to WebP
  on the phone before upload. (2026-11-05)

- **Dukandars may deliver up to 6 km** (was 5) — the owner asked for 3 to 6 km depending on how
  spread out the area is; the admin panel can still set up to 15 km or the whole city. (2026-11-11)
- **A saved address with a pin is the only place an order can go** — typed-only addresses
  left the rider guessing and let an order slip outside a dukan's radius (the check used the
  browsing point, not the address). Now `place_customer_order` takes an address id, checks it
  is the caller's, has a pin and is inside the radius, and snapshots text, landmark and pin on
  the order. The chosen address also is the browsing point (`td_addr` beside `td_loc`), and
  the address's own pin beats the cookie copy so an edit on another phone is respected. (2026-11-11)
- **Fixed pin, moving map** — the pin stays in the middle and the person slides the map under
  it, as delivery apps do: exact, and never hidden under a thumb. Leaflet loads only on the
  address screen. Its container's class list never changes after mount, because React rewrites
  the whole attribute and would wipe the classes Leaflet adds (the map went blank). (2026-11-11)
- **OpenStreetMap tiles and Nominatim, behind settings** — free and good enough for one city;
  the owner chose it over Google Maps (which needs a billing card). Tiles are cached by the
  service worker in their own cache. Nominatim allows about one request a second for the whole
  app and no search-as-you-type, so answers are cached by a pin rounded to 11 m and search runs
  on submit. `NEXT_PUBLIC_MAP_TILE_URL` and `GEOCODING_PROVIDER` swap either. When the geocoder
  is off or down the nearest delivery area is used ("Near Latifabad"), never an error. (2026-11-11)
- **Five addresses, one default, kept by triggers** — a cap stops junk, and the default moves
  in the same statement that sets it (a unique index allows one), so the app does plain
  inserts and updates under RLS. (2026-11-11)
- **Server Actions read the language from the cookie (`actionLocale`)** — `getLocale()` reads
  a route param, and an action has no route. (2026-11-11)
- **One tile per product across dukans** — three dukans selling Milkpak made three identical
  tiles. Lists that mix dukans now show the cheapest offer (then the quickest) once, and the
  product page lists the other dukans with their price and time. Inside one dukan every item
  shows. The grouping key is the catalogue product; a dukan's own unlinked item stands alone. (2026-11-12)
- **Product stars only from buyers, shared through the catalogue product** — a rating is tied
  to a delivered order line, written only by `rate_order_items`, and counts towards the
  catalogue product so every dukan selling it shows the same stars (a dukan's own item keeps
  its own). Totals are kept by a trigger in `product_rating_stats`. Nothing is shown at zero
  ratings; made-up stars would be found out on the first order. (2026-11-12)
- **Storefront search reuses the catalogue's aliases** — Roman Urdu names, brand nicknames and
  category words already exist for the dukandar's catalogue (`product_aliases`); the customer
  search scores against the same table with trigram similarity, so "doodh" finds milk. (2026-11-12)
- **`storefront_categories()` and `storefront_categories(lat, lng)` are two functions** — the
  second counts what can be delivered to a place and takes the place without defaults, so a
  call can never match both. (2026-11-12)
- **The hosted database keeps a few retired function signatures** — the Supabase connector
  will not run `drop` without a confirmation the owner cannot give from the phone, so on the
  hosted project the old `place_customer_order(…, text, …)` only raises `address_required`,
  and the older `storefront_products` (6 arguments) and `my_buy_again(integer)` remain beside
  the new ones. The app always sends `p_sort` and the delivery point, which only the new ones
  accept. The local database (migrations) drops them; a later clean-up with a Supabase access
  token removes them on the hosted project. (2026-11-12)

- **Customer cancellation is fair to the dukan** — free while the order is only placed; for 2
  minutes after the dukan accepts, if not packed, with a reason (the dukan is told why); never
  once packed or on the way. Big delivery apps work the same way (Blinkit stops cancelling once
  packed, Foodpanda once the restaurant starts). Cash on delivery means there is no fee to
  charge, so the window is short instead. The rule lives in `update_customer_order_status`;
  `src/features/customer-orders/cancel-policy.ts` keeps the same 2 minutes for the screen.
  Cancel sits in the order's ⋮ menu, not as a big button. (2026-11-12)
- **Checkout keeps only options that help both sides** — "Did you forget?" (one delivery for the
  shopper, a bigger basket for the dukan), change for cash (the rider brings the right change),
  the missing-item choice, instructions, a clear bill and the cancellation rule. No tips, no
  handling or small-cart fees, no surge: COD shoppers in Hyderabad distrust surprise charges, and
  the dukan already sets its own delivery fee and minimum. Promo codes come with the khata work.
  (2026-11-12)
- **The dukan sees the customer's record at its own dukan only** — delivered and
  self-cancelled counts from its own orders (RLS), not across dukans. (2026-11-12)

## Smoothness

- **Low-end phones get a lighter app, decided before first paint** — `src/lib/device.ts` adds
  `lite` to <html> when the phone has 2 GB or less, 4 GB with 4 cores or fewer, or Data Saver
  on. `lite` turns the frosted `material` bars solid and skips page fades: backdrop blur is
  repainted on every scrolled frame and was the main source of stutter. (2026-11-28)
- **Page changes use React's <ViewTransition>, kept short** — one boundary around the page
  content in the app shell (160 ms fade, taps pass through, none with reduced motion). No
  directional slides: the browser back gesture carries no direction. (2026-11-28)
- **Quick view swipes through the list it was opened from** — the product sheet takes the
  grid's products as `siblings`; a sideways swipe (touch events, so vertical scrolling is never
  blocked) or the arrows move to the neighbour. A gallery with several photos keeps its own
  swipe for photos. (2026-11-28)
- **Owner's reference app** — the owner likes Foran Delivery (Hyderabad and Karachi). We study
  its public listing for patterns (quick view with swipe, search inside a store, lighter on
  low-memory phones, open stores first) and never copy its name, look or assets. (2026-11-28)

## Control panel

- **English only** — the owner's call: `proxy.ts` serves `/admin` in English whatever language the
  same person reads the app in, and new `admin.*` texts live in `en.json` alone. (2026-12-24)
- **Password first, then a 4-digit PIN, and the lock is in the database** — the owner's call. A
  screen in the app could be walked around with a stolen session, so `private.is_admin()` and
  `private.my_desks()` answer "no" until `private.panel_sessions` has an open row for this very
  sign-in (`session_id` of the token). Every admin function and every policy for the team stands on
  those two, so a new page or function is locked without doing anything for it. (2026-12-24)
- **Being on the team and having the panel open are two things** — `private.team_desks(user)` is the
  role (menus, alerts, who may switch to admin); `private.my_desks()` is what they may do now. Use
  the first only where no data of others comes back. (2026-12-24)
- **Four digits are enough because guessing stops** — five wrong tries lock the account for 15
  minutes, then an hour, then a day, and the owners are told. PINs are stored as bcrypt hashes; easy
  ones (1234, 0000, a year, the end of one's own number) are refused. (2026-12-24)
- **A fresh PIN for what cannot be taken back** — Excel files, money, passwords, the team, deleting
  an account and the lock's own rules want a PIN typed in the last five minutes
  (`private.require_fresh()`, error `pin_needed`; `usePin()` asks and tries again). (2026-12-24)
- **Lost PIN** — the paper code with the password, or another owner clears it (Security, Team). The
  only owner who lost both runs `select private.clear_pin('+92…')` in the SQL editor of the
  database. There is no way back in through the app on purpose. (2026-12-24)
- **Employees take no files until the owner says so** — whole lists of people and money leave only
  as files, so `security.files` is `owners` by default. (2026-12-24)
- **Nothing of the panel is cached** — the service worker answers `/admin` and signed photo links
  from the network only, and its own policy (`next.config.ts`) lets the panel talk to nobody but
  this site, its database and the map. Going to the lock screen is a real page load, which empties
  the tab's memory. (2026-12-24)

- **Automatic rules look back a short while and never twice** — switched on for the first time, a
  rule must not write to everybody who ever left. Each looks at the last days only and remembers in
  the coupons, follow-ups and notes it made; there is no separate list of runs. One code a day per
  rule. They run every 15 minutes and only in daytime. (2026-12-24)

- **Opening the app is counted once a day** — `app_visits` holds the day, the role, the kind of app
  and the Android version of a signed-in person. No pages, no places, no visitors, and the team is
  left out of the figures. That is enough to see who stays and who has an old app. (2026-12-24)

- **Tez in the panel cannot change anything** — there is no tool for it. `admin_prepare()` tries a
  change out, always rolls it back and keeps it in `ai_actions`; the card on the screen is drawn from
  what the database said, not from what the model said; the tap on Confirm runs `admin_confirm()` with
  the person's own desks and PIN. So a wrong or tricked model can at worst show a wrong card. The
  team, the lock and the rules of security are refused even as a card. (2026-12-25)
- **No person's data goes to the AI company** — the free tier of Gemini may use what it is sent. The
  `Veil` (`assistant/veil.ts`) gives every record a short name (`person_3`, `shop_1`), `reads.ts`
  picks the fields that go out one by one (a new column stays home until somebody adds it), and every
  text is searched for numbers, emails, CNICs and known names once more on the way out. Chats, reviews,
  notes, addresses and map places are never sent; dukan names, product names and figures are. The
  limit: a name typed into the question that matches no account goes out as typed. (2026-12-25)
- **The panel's Tez is separate from the app's Munshi** — own route (`/api/tez`), own prompt, the
  stronger model first (`GEMINI_MODEL_PANEL`), and no code of it in the customers' download. The talk
  lives in the tab and is gone when the panel locks. `ai_actions` keeps the question in its hidden
  form. (2026-12-25)
- **Voice in the panel is a speech service** — what is spoken cannot be hidden before it is text, so
  the listening screen asks people to type names and numbers. (2026-12-25)

- **Frosted glass in the panel only** — the owner asked for Apple-style glass in the control panel.
  `glass`, `glass-panel` and `glass-well` in `globals.css` are for `/admin`; the app keeps white cards
  and frosted bars. Text sits on panels opaque enough for WCAG AA in light and dark, which
  `e2e/panel.spec.ts` measures on every page. (2026-12-24)
- **Settings are rows, with one list of what may be in them** — `platform_settings` is what every app
  may read, `team_settings` is for the team only (time limits, the lock's rules, automatic work).
  `private.setting_spec()` names each field with its type and limits, `private.save_setting()` is the
  only way in, and `src/lib/platform/config.ts` holds the same defaults for a database that has no row
  yet. A setting that must stay private never goes into `platform_settings`. (2026-12-24)
- **One way to change anything** — `private.run_change(kind, target, patch)` serves the screens, the
  changes planned for later, Undo and Tez alike, so all four have the same checks and the same line in
  the activity log. What cannot be undone has no Undo button, not one that fails. (2026-12-24)
- **Open apps hear one pulse** — a change that people see touches one row, and every app reloads its
  data. Listening to each table would have cost every phone a dozen channels. (2026-12-24)
- **Realtime waits for the sign-in** — a channel that joined before `setAuth()` counted as a visitor
  and stayed silent, so new orders came only by push. Always `listen()` from `@/lib/supabase/live`.
  (2026-12-24)
- **An edit of the master list reaches every shelf** — dukans and distributors hold copies of names
  and photos; a copy follows the master unless its owner wrote their own words. "Off" takes the
  product out of shops, wholesale and old carts. (2026-12-24)
- **Opening hours are rules now, not decoration** — an order at night is refused by the database, and
  the cart says so before the tap. A dukan without hours is always open, as before. (2026-12-24)
- **TezDukan's account with a dukan is its own book** — `shop_dues`: commission, coupons we promised,
  payments. Lines are never changed; a wrong one is crossed out with a reason. The khata between a
  dukan and its customers or distributors stays out of the panel. (2026-12-24)
- **The team hands out new passwords** — nothing can send an SMS yet, so after a call the team gives a
  password once; it wants a fresh PIN and is logged without the password. Goes when SMS works. (2026-12-24)
- **Words are tried before they are saved** — a text with a missing `{name}` or a broken plural would
  take a screen of the app down, so the panel renders it first and refuses what fails. (2026-12-24)
- **A finished chat goes back to Tez** — "Done" ends the team's turn; the person's next question is
  answered at once by the assistant instead of waiting for somebody who has left. (2026-12-24)
- **Employees have their own front page** — My work shows a person's chats, calls and numbers. Sales
  and money figures are for owners and the money desk; an employee sees their own chats and the ones
  nobody has taken, an owner sees all. (2026-12-24)
- **Orders close themselves only when told to** — reminding a dukan and telling the team are on;
  cancelling an order nobody answered and closing a dukan that misses several are off until the owner
  switches them on, because both cost somebody a sale. (2026-12-24)
- **No daily figures by push** — a lock screen shows them to anybody, before the PIN. Alerts to the
  team say that something waits, never how much was sold. (2026-12-25)
- **Dates in files are 2026-12-24** — the screen says 24/12/2026, but Excel on a computer set to
  American dates turns that into text. Every file taken is a line in the activity log. (2026-12-24)
- **The lock is tested as a whole** — `54_panel_sweep.test.sql` calls every function of the panel and
  reads every table as a shopper and as a team member whose panel is shut. A new function without a
  lock fails there on the day it is written. (2026-12-25)

## Push delivery and broadcasts

- **The database sends push the moment it is queued** — a statement trigger on
  `message_outbox` calls the app's `/api/push/flush` through pg_net (at most every 3 seconds;
  a broadcast to thousands makes one call), and pg_cron runs `private.push_flush_sweep()` every
  minute for anything waiting over 20 seconds. Before, push left only after an app action, so
  phones lit up when TezDukan was next opened (owner's report, 12 Nov). (2026-11-12)
- **No hand-copied secret for it** — the database makes a random token (`private.push_flush`)
  and the app checks it with `push_flush_token_ok()` (service role). The earlier plan needed
  CRON_SECRET written into Vault, which could not be done from the owner's phone. The hosted
  project only needs the app's address in `private.push_flush.url`. (2026-11-12)
- **Broadcasts are notifications, not a separate channel** — `admin_broadcast` writes one
  notification per person (kind `promotion`, event `broadcast`), so the in-app list, push and
  read state all work as for any alert. Audiences: customers (no dukan or distributor account),
  dukandars (active dukan members), distributors (active distributor members), everyone, or one
  person by phone. Group sends: five an hour per admin; all in the audit log. (2026-11-12)

- **Hosted database, 15 Nov** — the cancel window, the support assistant, push-at-once and
  broadcasts are on the hosted project (versions 20261112120000 to 20261112140000 recorded);
  `private.push_flush.url` is the live app. `remove_order_item` is not: the Supabase connector
  asks for a confirmation on any `delete` (even inside a function), and that question never
  reaches the owner's app. It needs a Supabase access token (Management API) or the owner
  answering the connector from a desktop. Until then the dukandar's "Remove it" shows an error
  and "Send similar" works. (2026-11-15)

## Support

- **The AI answers support first; the team is called only when needed** — the assistant
  (Gemini, the same key as Tez) answers from the published help answers (`help_questions`, written in the panel in
  three languages; the Help page shows the same words) and the person's own latest orders, in their language. It
  offers "Should I connect you with my team?" when it cannot fully help, the person is upset or
  asks for a person, or money or a dispute is involved; Yes notifies every admin and support
  member once. The team is not notified of each message while the assistant answers (owner's
  request: a notification only when the person wants the team). (2026-11-12)
- **Only the server writes as the assistant** — `post_support_assistant_reply`,
  `post_support_assistant_note` and `support_assistant_unavailable` are granted to the service
  role only; the reply is generated in `after()` once the person's message is saved and arrives
  over Realtime, so sending stays instant. (2026-11-12)
- **Never leave a person waiting** — no AI key: the chat goes straight to the team. The AI busy
  or slow: "please ask again"; twice in a row: the team takes over. (2026-11-12)
- **The reply language comes from the message, not the app language** — the FAQ is English, so
  without a hint the model drifted into English for Roman Urdu questions;
  `src/features/support-ai/language.ts` picks Urdu script, Roman Urdu or English. (2026-11-12)

## Notifications

- **Alerts always reach the phone screen** — the service worker no longer skips the system
  notification when TezDukan is open (owner's call: a dukandar must not miss an order). A
  pg_cron + pg_net job calls `/api/push/flush` every minute (secret in Supabase Vault, set up by
  `hosted:setup` when CRON_SECRET is given); it also keeps the server warm. (2026-11-05)

## TezDukan's own riders

- **Off by default, and the dukan still delivers** — a dukan's own boy is faster and costs nothing;
  TezDukan's rider is for a dukan with nobody to send. The team chooses "when a dukan asks" or
  "every delivery", and whether the app or a person picks the rider. (2026-12-25)
- **New tables, not the distributors' `riders` and `trips`** — those belong to a company and carry
  planned rounds; a rider of the platform has one or two orders, a duty switch and cash of many
  dukans. `fleet_riders`, `rider_jobs` and `rider_ledger` are closed to everybody but the team's
  desks; riders, dukans and customers get functions that say only what each needs. (2026-12-25)
- **Only the last place is kept, and only on duty** — no trail of anybody's day. The dukan sees the
  rider coming; the customer sees the place once the goods are on the way, and the phone number is
  gone after delivery. The buyer's name, number and door reach a rider only after "yes". (2026-12-25)
- **Whose money it is** — cash taken at a door is the rider's debt to TezDukan (`took`), pay for the
  order is TezDukan's debt to the rider (`earned`), and the dukan's share goes into its dues as
  `rider` (delivery fee kept, goods owed). Entries are crossed out, never deleted; a rider at the
  cash limit gets only orders that are paid already. (2026-12-25)
- **Riders poll instead of Realtime** — they have no right to read the tables, so there is nothing
  for Realtime to send. Twelve seconds on duty, plus a push for every new order. (2026-12-25)

## Products and leads from a file

- **The preview is a rehearsal, not a guess** — `admin_upload` without an upload number saves the rows
  and rolls back, so what the panel shows went through the same checks as the real thing
  (`private.save_entity`). With a number it saves; the PIN is asked first. (2026-12-25)
- **An empty cell changes nothing** — a price list with two columns must not wipe names and photos.
  Rows find their product by barcode, then code, then name and pack; a name alone counts only while
  one product has it. Leads are found by phone. (2026-12-25)
- **One file is one line in the activity list, and one Undo** — every row still has its own line on
  its product or lead. Taking a file back skips what somebody changed since; what the file added is
  switched off, not deleted, and the same file brings it back. (2026-12-25)
- **.xlsx is read in the browser without a library** — only the words and numbers of the first sheet
  matter: a zip and three small XML files, 200 lines with tests. The unpacked size is capped, since
  a small zip can hold gigabytes. (2026-12-25)
- **Barcodes like 8.96E+12 are not believed** — a CSV saved by Excel has lost the digits. The panel
  says so and leaves the barcode as it is. (2026-12-25)
