# Contributing to Taksal

Thank you for your interest in contributing to Taksal!

## Prerequisites

- **Node.js `>= 22.5`** (Node 24 recommended; required for `node:sqlite`)
- **Git** (`>= 2.30`)
- Optional: `gh` CLI for GitHub cockpit testing, Chromium (installed via `npx playwright install chromium`) for E2E UI tests

## Local Setup

```bash
git clone https://github.com/rbaljinder/taksal.git
cd taksal
npm install
npm run migrate        # initializes local taksal.db from db/migrations/V1__create.sql
npm start              # starts local workbench at http://127.0.0.1:4111
```

To explore with pre-seeded multi-repo diffs, PRs, and workflows:

```bash
node bin/taksal.mjs --demo
```

## Verification Before Opening a Pull Request

Every PR must pass the same checks enforced by CI:

```bash
git diff --check       # no whitespace or conflict markers
npm run check:all      # schema, types, design, security, and index checks (must output "ok")
npm test               # full unit & integration test suite
npm run qa:e2e         # 3-viewport Playwright E2E checks (requires Chromium)
npm run verify:pack    # clean-machine tarball & isolated CLI smoke test
```

## Project Layout

- `app.ts`, `resources.ts`, `views.ts`, `dashboard.ts` — App configuration, database resources, views, and telemetry
- `commands.ts` & `server/commands/` — Server-side two-phase transactional commands
- `server/` — Isolated Git worktrees, agent orchestration, diagnostics, workflows, visual diff, analytics, GitHub, and connectors
- `routes/` — Custom HTTP/SSE streaming and webhook endpoints
- `pages/workbench.page.tsx` & `pages/workbench/` — Full-bleed workbench UI components
- `bin/taksal.mjs` — Standalone CLI, daemon manager, and stdio MCP bridge
- `db/migrations/V1__create.sql` — Consolidated SQLite/Postgres-ready schema
- `tests/taksal.test.ts` — Unit & integration test suite
- `scripts/` — E2E QA runner (`qa-e2e.mjs`), domain seeder, and packaging verifier (`verify-pack.mjs`)

## Core Invariants to Preserve

1. **Zero secrets in SQLite or `.taksal/` files** — store environment variable names only, never raw keys or webhook URLs.
2. **Path containment** — all file/Git operations must stay strictly inside the target worktree.
3. **Client/server separation** — never import from `server/*` inside `pages/*`.
4. **Add a regression test** — new behavior or bug fixes should include a focused test in `tests/taksal.test.ts`.
