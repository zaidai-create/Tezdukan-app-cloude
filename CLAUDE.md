# TezDukan — working rules

@AGENTS.md

Read `PLAN.md` for architecture, routes and the data model; `DECISIONS.md` for why things are
the way they are. This file is the short list of rules to follow on every change.

## Commands

| Task | Command |
| --- | --- |
| Install | `pnpm install` |
| Dev server | `pnpm dev` (http://localhost:3000) |
| Production build / start | `pnpm build` / `pnpm start` |
| Typecheck | `pnpm typecheck` |
| Lint / format | `pnpm lint` / `pnpm format` (check: `pnpm format:check`) |
| Unit tests | `pnpm test` (watch: `pnpm test:watch`) |
| E2E tests | `pnpm test:e2e` (both viewports; needs dev DB + seed) |
| Screenshots | `pnpm screenshots` (writes `e2e/__screenshots__/`) |
| Local Supabase | `pnpm db:start` / `pnpm db:stop` / `pnpm db:status` |
| Reset DB (migrations only, then seed) | `pnpm db:reset && pnpm seed` |
| DB tests (pgTAP) | `pnpm db:test` |
| Lint SQL / advisors | `pnpm db:lint` |
| Generate DB types | `pnpm db:types` → `src/lib/supabase/database.types.ts` |
| New migration | `pnpm db:migration <name>` |
| Seed / remove seed | `pnpm seed` / `pnpm seed:reset` |
| Code graph (graphify) | `pnpm graph:install` once per machine, then `pnpm graph` |

Local Supabase needs Docker. If image pulls fail with "Data limit exceeded" (the default
registry rate-limits some networks), pull from Docker Hub instead:
`export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io`. In the Claude cloud container start
Docker detached so it outlives the shell (`setsid nohup dockerd > /tmp/dockerd.log 2>&1 &`) and skip
Studio: `supabase start -x studio,logflare,vector,supavisor,imgproxy`. Demo logins (password
`TezDukan-Demo-1`): `+923000000001` admin, `…02` dukandar, `…03` distributor, `…04` booker,
`…05` rider, `…06` customer, `…07` and `…08` multi-role. The control panel asks for a 4-digit PIN
after the password: choose one the first time (easy ones are refused). If a CSS change does not show in
`pnpm dev`, delete `.next/dev` (Turbopack's dev cache) and restart; if new Tailwind classes are
missing from a production build, delete `.next` and build again.
Local keys go in `.env.local` (see `.env.example`; values from `pnpm db:status`).

Before every commit: `pnpm typecheck && pnpm lint && pnpm test` (and `pnpm db:test` if SQL
changed). After a phase: also `pnpm test:e2e` and `pnpm screenshots`, then review them.

## Next.js 16.4 specifics (read the bundled docs in `node_modules/next/dist/docs/`)

- **Cache Components + Partial Prefetching are on.** Anything that reads the request
  (`cookies()`, `headers()`, the Supabase session, user data) must sit inside `<Suspense>`
  with a skeleton that matches the final layout. Keep layouts static; push dynamic reads down.
- Use `'use cache'` (+ `cacheLife`/`cacheTag`) for shared reference data (categories, brands,
  areas). Use `'use cache: private'` for session-derived reads. Never read cookies inside
  plain `'use cache'`.
- `proxy.ts` (not middleware) runs on Node: session refresh → locale rewrite → role routing.
- `params`, `searchParams`, `cookies()`, `headers()` are async. `revalidateTag(tag, profile)`
  needs a profile; use `updateTag` in Server Actions for read-your-writes.
- `experimental.useOffline` is on: use `useOffline()` (from `next/offline`) for offline UI.

## Code conventions

- TypeScript strict. No `any`; no non-null `!` on data from the network; parse with Zod at
  every boundary (forms, Server Actions, Route Handlers, RPC results we depend on, IndexedDB).
- Files: `kebab-case.tsx`; components `PascalCase`; hooks `useX`; Server Actions in
  `features/<domain>/actions.ts` with `'use server'`; queries in `queries.ts`; Zod in `schemas.ts`.
- Server-only modules import `'server-only'`. Never import the admin (service-role) client
  outside `src/lib/supabase/admin.ts` callers that are server-only and audited.
- Data access: reads in Server Components via the server client (RLS applies). Writes via
  Server Actions or RPC. Anything atomic (orders, stock, ledger, payments, POS bills) is a
  Postgres function. Client components use TanStack Query hooks from `features/*/queries.ts`.
- Optimistic updates for cart, stepper, status changes and khata entries, always with
  rollback on error and a toast (with Undo for reversible actions).
- Realtime: subscribe in a client hook with `listen()` from `@/lib/supabase/live` (it waits for the
  sign-in; a channel opened before that hears nothing), update the TanStack Query cache, clean up.
- Comments explain *why*, not *what*. Match the surrounding code.

## Money, numbers, dates, phones

- Money is integer **paisa** (`bigint` in SQL, `number` in TS; values stay < 2^53).
  Convert only at the edges with `src/lib/money.ts`. Display as `Rs 1,250` (no decimals unless
  paisa ≠ 0). Never use floats for money maths.
- Dates: `DD/MM/YYYY`, time zone `Asia/Karachi`, via `src/lib/format.ts`.
- Phones: store E.164 `+923001234567`; display `0300 1234567`; parse with `src/lib/phone.ts`.
- Numbers and prices use `tabular-nums`.

## Database rules

- Every table: `id uuid`, `created_at`, `updated_at` (trigger), `created_by`; financial tables
  add `deleted_at` and are never hard-deleted (reverse instead).
- The control panel is locked in the database: check a desk with `private.require_desk()` /
  `private.is_admin()` (both say no while it is locked), and add `private.require_fresh()` to
  anything that hands out many people's data, moves money or changes who may do what.
  Name its functions `admin_*`: `54_panel_sweep.test.sql` tries every one with the panel shut.
- What the panel saves goes through `private.run_change()` / `private.save_setting()` (checks, activity
  log, Undo, planned changes and Tez all hang on them). Settings nobody outside the team may read
  belong in `team_settings`, not `platform_settings`.
- RLS on every table, with pgTAP tests in `supabase/tests/`. Policies call helpers as
  `(select private.fn())`. No direct insert/update policies on financial or stock tables.
- Every foreign key and search column is indexed. Use enums for statuses.
- New schema change = new migration file (`pnpm db:migration name`). Never edit an applied
  migration that has been pushed. Regenerate types after every migration.
- Seeded rows are registered in `seed_registry` so `pnpm seed:reset` can remove them.

## Design rules (brand: section 3 of the spec)

- **Tokens only.** Colours come from CSS variables (`--primary`, `--mint`, `--awning`, `--ink`,
  `--muted`, `--canvas`, `--surface`, `--border`, `--danger`, …) exposed as Tailwind colours.
  No hex values or Tailwind palette colours (`bg-green-500`) in components.
- Status colours are fixed app-wide: green = paid/delivered/in stock; amber = pending/due soon;
  red = overdue/cancelled/out of stock. Use `<StatusBadge>`.
- Type: headings Plus Jakarta Sans 600/700; body and numbers Inter (`tabular-nums` for prices
  and tables); Urdu/Sindhi UI in Noto Naskh Arabic; Noto Nastaliq Urdu only for large display
  headings. Scale 12/14/16/18/20/24/30/36. Body never below 14px on mobile.
- 4px grid. Radius: 12px buttons/inputs, 18px cards, 22px banners, 28px bottom sheets;
  capsule controls (steppers, chips, the nav dock) are fully rounded. Minimum touch target 48×48.
- Depth is Apple-style and layered: `shadow-card` < `shadow-raised` < `shadow-float`. Filled
  primary controls are top-lit (`sheen inset-shadow-edge shadow-glow`). The owner's Stitch
  design system (`docs/design/stitch/DESIGN.md`) is the visual reference; improve on it.
- Icons: Lucide only, one stroke width (1.75). **Never emoji** anywhere.
- Images: real photos only. Product images square on white, `object-contain`. Use
  `<ProductImage>` (blur placeholder, lazy, AVIF/WebP, branded initials fallback — never a
  broken-image icon).
- Signature motifs, at most one per screen: the **awning edge** (storefront headers,
  onboarding, order success, empty states) and the **speed lines** (loaders, order placed,
  Munshi listening).
- Must not look AI-generated: no purple gradients, no blobs, no cards inside cards, consistent
  spacing, real short copy for Pakistani shopkeepers. Frosted `material` is for bars only (the
  nav dock, sticky headers), never for cards. The one exception is the control panel (`/admin`), by
  the owner's decision: there use `glass` for bars, `glass-panel` for sections, `glass-well` for
  what lies inside them, and nowhere else in the app.
- Motion 150–250 ms ease-out; spring for ADD→stepper and the cart bar; respect
  `prefers-reduced-motion`.
- Every screen has designed loading (skeletons, never full-screen spinners), empty (awning +
  one clear action), error (with Retry) and offline states.
- Low-literacy friendly: icons always paired with labels, large numbers, short words, and a
  speaker button to read key information aloud.

## i18n and RTL

- No hard-coded UI text. Every string lives in `messages/{en,ur,ur-Latn,sd}.json` and is
  read with `useTranslations` / `getTranslations`. Keys are namespaced by feature.
- The control panel (`/admin`, keys under `admin.*`) is English only, by the owner's decision: write
  its new texts in `en.json` alone. `proxy.ts` serves `/admin` in English whatever the cookie says.
- Locales: `en` (default), `ur` (RTL), `ur-Latn` (Roman Urdu), `sd` (RTL, hidden until ready;
  falls back to Urdu). The locale lives in the `NEXT_LOCALE` cookie, not the URL.
- Use logical CSS (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`) so layouts
  mirror in RTL. Directional icons (chevrons, arrows) flip with `rtl:-scale-x-100`.
- Product names, prices and numbers stay LTR inside RTL text (`dir="ltr"` / `<bdi>`).

## Integrations

Every external service is an adapter in `src/lib/integrations/<kind>/` with a real
implementation and a **Sandbox** implementation chosen by env vars. Sandbox mode is labelled
"Sandbox" in the UI and behaves realistically. Never fake success silently.

## Testing

- Unit tests next to the code (`*.test.ts`) or in `src/**/__tests__`.
- E2E in `e2e/`, run at 390×844 (mobile) and 1440×900 (desktop).
- Panel journeys use `openPanel()` from `e2e/support/panel.ts`: its own team member, password, PIN.
- Each feature is covered by at least one test. RLS changes need pgTAP coverage.

## Git

- Work on the designated feature branch. Commit after each working feature with a clear
  message; keep `CHANGELOG.md` current. Never commit secrets (`.env*` except `.env.example`).

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
