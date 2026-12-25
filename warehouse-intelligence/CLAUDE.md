# Warehouse Intelligence — working rules

A separate product that happens to live in the TezDukan repository. It shares no code, database,
packages or settings with TezDukan, and TezDukan's tools ignore this folder. Read
`docs/ARCHITECTURE.md` for how it works, `docs/DECISIONS.md` for why and `docs/LIMITS.md` before
promising anything.

## Commands (run in `server/`)

| Task | Command |
| --- | --- |
| Install | `uv sync` |
| Tests | `uv run pytest -n 3` (starts its own throwaway Postgres; needs the Postgres server tools) |
| Tests with models and video | `uv run pytest -n 2 -m slow` |
| Lint | `uv run ruff check wi tests` |
| Everything in one window, on this computer | `uv run --extra try python -m wi start` |
| Demo with an invented month | `uv run python -m wi demo` |

In `web/`: `npx tsc --noEmit`, `npx oxlint src`, `npx vitest run`, `npm run build`. The built files in
`web/dist` are kept in the repository, so that START works without Node: build before every commit.

## Rules that must never be broken

1. **Four layers stay apart.** What a camera saw (`movement`), what a person said (`label_fact`,
   answers), what a person approved (`authorisation`) and what the stock is (`ledger_*`). Code never
   turns one into the next without the step in between.
2. **Only a signed-in person changes stock**, through the functions in `server/wi/db/migrations`.
   The camera and learning processes use the database role `wi_worker`, which has no right to call
   them. Never add a grant that changes this.
3. **A prediction is never a label.** Training reads `label_fact` only, and a row there needs a person.
4. **A bill is not proof of goods.** Stock comes from a counted and approved delivery.
5. **Never accuse anyone.** All text about events and cases comes from `wi/core/wording.py`. It states
   what was seen and which record is missing. A test bans accusing words.
6. **No made-up numbers.** Every accuracy figure in the product or the docs names the data it was
   measured on. When there is not enough data, say so.
7. **No face recognition.** People are named only by sign-in or by a badge they agreed to wear.
8. Only use models and code whose licence allows commercial use (Apache, MIT, BSD). No AGPL.

## Conventions

- Python 3.12, typed, `ruff` clean. Business rules live in SQL functions; Python calls them.
- Money is integer paisa. Times are UTC in the database and shown in the site's time zone.
- Migrations are numbered files that run once. Never edit one that has been released.
- New behaviour comes with a test. A bug fix starts with a test that shows the bug.

## Look and language

- English only, short plain words; made for Pakistani godowns that are not tidy. Nothing may need racks,
  places or labels before it is useful.
- The owner's taste, taken from their own earlier designs: glass over a calm light background, one deep green
  for actions, large calm numbers, soft shadows, Plus Jakarta Sans and Inter, Lucide icons, no emoji. Colours
  and sizes are variables at the top of `web/src/style.css`; day and night are both designed.
- The live picture is the centre. Every screen works on a phone 360 pixels wide.
