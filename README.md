# Taksal (`0.0.1`)

A local-first, assistant-first multi-repo coding IDE & orchestrator built on [**Mistri `1.7.0`**](https://github.com/rbaljinder/mistri) (`@mistriwork/mistri`, `@mistriwork/acp`, `@mistriwork/agent-ui`, `@mistriwork/agent-ui/pierre`) and [**`@pierre/diffs@1.7.2`**](https://diffs.com) (`@pierre/diffs/react` + `@pierre/diffs/edit`).

> **Early Preview (`0.0.1`):** Actively under local testing and iteration. Schema is consolidated into a single migration ([`db/migrations/V1__create.sql`](db/migrations/V1__create.sql)).

## Core Capabilities

| Pillar | Capabilities in Taksal |
| --- | --- |
| **Assistant-First Workbench & Code/Diff IDE (`@pierre/diffs@1.7.2`)** | Opens with the **Assistant thread & unified single-card composer front-and-center** (clean Welcome Hero on fresh repos, `Enter`-to-send / `Shift+Enter` newline, **smart auto-titling**, live Mistri `1.7.0` SSE streaming strip + mid-turn diff refresh, **inline Retry Turn & crash-safe `onStepCheckpoint` recovery**, **reload-safe URL deep-links (`usePersistedParam`)**, **multi-select bulk archive/stage/approve (`useBulkCommand`)**, and **per-turn Worktree Checkpoints & reversible `/rewind`**), paired with Shiki syntax-highlighted **Unified & Side-by-Side Split** diffs (`<PatchDiff>`), **Hunk-level Git Stage / Unstage / Revert** + **Commit History / Cherry-Pick / Squash** + **Inline Git Blame**, **Verbatim-Verified Hybrid Pre-PR Diff Review** (`verifyVerbatimQuotes` + `verifyFactsSubset`), **Keyboard-first Diff Navigation (`j`/`k`/`v`/`s`/`r`) & `?` Shortcuts Cheat Sheet**, live in-place code editing (`@pierre/diffs/edit` + `useBlocker` unsaved-edit guard), **Live SSE Streaming Zero-Secret Worktree Terminal** (`routes/terminal-stream.route.ts`, `@mistriwork/acp` `buildSafeChildEnv` + `killProcessTree`), **Ripgrep cross-repo + history search** (`⌘⇧F`), and **`⌘P` Quick-Open**. |
| **GitHub PR Inspector, Stacked Cascade Rebase, Webhooks & Actions/Logs (`server/github.ts`)** | Pick & watch repositories, **My PRs**, **Review Queue**, **Stacked & Multi-Repo PR Dependency Train** (**Merge Train** + **1-Click Cascade Rebase**), **Auto-Generated PR Proof Bundles**, optional **HMAC-SHA256 GitHub Webhook** (`routes/webhooks/github.route.ts`), zero-worktree **Inspect PR** drawer, **Batched Inline Review Composer** (queue `file:line` comments + GitHub ````suggestion` blocks), GraphQL thread **Resolve**, **Fix All Threads**, **Update Branch**, **Pre-Merge Gate Strip**, **Actions & Logs** (**Workflow Dispatch**, job/step tree, ANSI-cleaned logs, **CI Artifacts**, clickable `file:line` annotations), and real `pull/<n>/head` checkout. |
| **Unified Connectors Hub (`server/connectors.ts`)** | Zero-secret connectors for **Jira, Confluence, Slack, and Microsoft Teams** (stores ONLY `credential_env` env-var names in SQLite — never raw tokens or webhook URLs). Live REST/webhook adapters with offline sandbox fallback, alert routing (`Approvals`, `Routines`, `PRs & CI`), GFM spec previews, **Pin to Session**, and 1-click **Start Worktree Session** (`feat/<key>-<slug>`). |
| **Interactive Browser Preview, Cross-Repo Services & Worktree DB Hooks** | Auto-discovered service presets (`package.json`, `docker-compose.yml`, `Makefile`, `.taksal/services.json`), cross-repo `TAKSAL_SVC_<ALIAS>_URL` env injection, **ephemeral worktree DB seed/reset hooks**, **1-click rogue listening port adoption** + live **CPU% / RAM** telemetry, **Session / All Worktrees** fleet drawer with **Port Collision** alerts, interactive Playwright preview (**Before/After Visual Curtain Slider** + Lightbox), `SPEC.md` **`flow:` user-journey** checks, **Copy PR Proof** Markdown export, and **Race Mode Verification Scorecards**. |
| **Live Context, Compact Repo Map, External MCP, Eval Baselines & Spend Guardrails** | Cacheable **Compact Repo Map** + repo-native rules (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `copilot-instructions.md`) + `.taksal/skills/*/SKILL.md` auto-injected in `beforeTurn`, **Live Prompt & Cache Inspector** tab, **Reusable Context Packs (`.taksal/packs/*.json`)**, **Live External `.mcp.json` Server Probe & Approval-Gated `external_mcp_call` Mounting**, **Mistri 1.7.0 Hard USD Spend Ceilings (`budget.maxCostUsd`), Refusal-Safe AI Usage Metering (`withAiUsageTracking`), `estimateModelCost` pricing, `.taksal/evals/baseline.json` Regression Gating (`compareEvalSummaries` + `checkPromptDiffGate`), & `defineCommands({ wrap })` Zero-PII Command Telemetry**, live disk re-read of pinned files & line slices, and stale tool-output pruning. |
| **Multi-Agent Task DAG Workflows & Scheduled Routines (`server/workflows.ts`, `server/routines.ts`)** | **Multi-Agent Task DAG** planner/executor with topological waves, parallel file-collision detection, conflict-aware worker branch synthesis, and **Reusable Repo Workflow Templates (`.taksal/workflows/*.json`)**, alongside safe scheduled/event routines (`visual_qa`, `ci_triage`, `security_audit`, `cleanup`, `custom`) and an opt-in background scheduler (`npx taksal --scheduler --sync-github`). |
| **Live Cluster Studio, Environment Doctor & Standalone App Mode** | **Environment & Provider Doctor** (`/doctor`, `taksal doctor`, `⌘K`) probing zero-secret LLM API keys, ACP CLIs, and local toolchain with **1-click interactive CLI sign-in** and **live provider readiness badges** in `ModelPicker`; mid-turn **Stop / Cancel**; **Auto-Watch Diff** + granular worktree Git ops; **Live Cluster Studio** (`⌘⇧O`) combining an **Isometric Taksal Forge** + **Multi-Track Execution Stream**; isolated Git worktrees via `@mistriwork/acp`, multi-repo sessions, native Mistri `{ pause }` + `resumeAgentTurn` **"Needs You"** queue, Unified Notification Inbox (`⌘I`), and 1-click **Standalone App Window** (`npx taksal --app`). |

## Architecture on Mistri `1.7.0`

- **Single Consolidated Migration (`db/schema.sql`, `db/migrations/V1__create.sql`)**: 20 SQLite-first / Postgres-ready tables covering repositories, isolated worktrees, multi-repo sessions, messages, approvals, diff comments, processes, context items, visual snapshots, verification runs, routines, GitHub PRs, connectors, and external feed items.
- **Two-Phase Transactional Commands & Custom Routes (`commands.ts`, `routes/`)**: 111 commands wrapped in Mistri `1.7.0` `defineCommands({ wrap })` zero-PII telemetry middleware, plus custom SSE (`routes/terminal-stream.route.ts`) and HMAC-SHA256 webhook (`routes/webhooks/github.route.ts`) routes.
- **Modular Full-Bleed IDE (`pages/workbench.page.tsx`, `pages/workbench/*.tsx`)**: Built on `@mistriwork/agent-ui` + `@mistriwork/agent-ui/pierre` with Rolldown code-split Shiki chunks, zero `--design --security --indexes` warnings (`npm run check:all`), GitHub Actions CI (`.github/workflows/ci.yml`), and 3-viewport automated Playwright E2E checks (`npm run qa:e2e` across 1440px dark, 1280px light, and 1024px compact).
- **Repo-Native Intelligence & Persistence (`.taksal/`)**: Persistent project memory (`.taksal/memory.md` + `memory.json`, secret-redacted and auto-injected into turns), custom agent personas (`.taksal/personas/*.json`), visual workflow DAG templates (`.taksal/workflows/*.json`), pure-Node PNG visual QA baselines (`.taksal/baselines/*.png`), and Smart Routing budget policies (`.taksal/routing.json`).
- **Built-In HTTP, MCP, Daemon & CI CLI**: `/api/apps/taksal/v1/$mcp`, persistent background daemon (`taksal daemon start|status|logs|stop`) + OS alert bridge, and scriptable `--json` CLI (`doctor`, `review`, `eval`, `workflows`, `workflow run`, `memory`, `personas`, `export`, `stats`).

## Quick Start (Node >= 24)

```bash
git clone https://github.com/rbaljinder/taksal.git
cd taksal
npm install
npx taksal --app                    # opens Taksal in a frameless desktop app window (Chrome/Brave/Edge)
npx taksal                          # or opens in your default browser tab (--no-open for headless)
npx taksal daemon start --scheduler --sync-github  # persistent detached daemon + background routines
```

Want a guided tour with sample multi-repo diffs, PRs, connectors, and routines?

```bash
npx taksal --demo --app
```

Taksal starts in local zero-sign-in mode (`auth: { mode: 'local', defaultRole: 'owner' }`) on `http://127.0.0.1:4111` (override with `--port`), auto-migrates SQLite on first run, registers your current Git repository automatically, and displays 1-click **Fresh-Repo Quickstart** cards (*Scan Repo & Generate `SPEC.md`*, *Sync GitHub PRs*, *Start from Jira/Slack*, *Spawn Researcher*, and *Write `.mcp.json`*). You can also launch against any repo on disk with `npx taksal /path/to/your-repo`.

### Bundled Leading ACP Harnesses & Credentials

Taksal bundles the 3 leading ACP coding harnesses directly in `package.json` — so after `npm install`, they work out of the box with your existing CLI login (zero API keys required):

- **Claude Code ACP (`@agentclientprotocol/claude-agent-acp`):** Pick **Claude Code (ACP v1)** in the composer model picker (uses your Claude login or `ANTHROPIC_API_KEY`).
- **OpenAI Codex ACP (`@agentclientprotocol/codex-acp`):** Pick **OpenAI Codex (ACP v1)** (uses your Codex login or `OPENAI_API_KEY`).
- **Gemini CLI ACP (`@google/gemini-cli`):** Pick **Gemini CLI (ACP v1)** (uses your Gemini login or `GEMINI_API_KEY`).

Export any of these optional environment variables for direct native API models or integrations (never persisted in SQLite; inspect anytime via **Env & Keys** or `/doctor`):

- **Direct API Models:** `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`
- **GitHub:** authenticated `gh` CLI (`gh auth status`) or `GITHUB_TOKEN`
- **Connectors:** `JIRA_API_TOKEN` (+ optional `JIRA_EMAIL`), `CONFLUENCE_API_TOKEN`, `SLACK_WEBHOOK_URL`, `TEAMS_WEBHOOK_URL`

### Control Taksal via MCP (From Taksal, Claude Code, Codex, Cursor, or Gemini CLI)

Taksal exposes its entire control plane (220+ tools across worktrees, sessions, GitHub PRs, connectors, routines, verification, and previews) as an **MCP 2025-03-26 server**:

- **1-Click `.mcp.json` Setup:** Click **Write `.mcp.json` to Repo** in the **Plugins & MCP** modal (or clean-tree Quickstart) to merge Taksal's loopback HTTP + stdio MCP servers into your repo without touching existing MCP servers.
- **Claude Code (1-liner over Streamable HTTP):**
  ```bash
  claude mcp add --transport http taksal http://127.0.0.1:4111/api/apps/taksal/v1/$mcp
  ```
- **Stdio MCP Bridge (`.mcp.json` for Claude Code / Claude Desktop / Cursor / Codex / Gemini CLI):**
  ```bash
  npx taksal mcp-config          # prints ready-to-paste .mcp.json
  npx taksal mcp                 # runs stdio JSON-RPC bridge to live Taksal server
  ```
- **Inside Taksal Itself (Native + ACP CLI Workers):** Every native agent has built-in `taksal_mcp_list`, `taksal_mcp_read`, and `taksal_mcp_run` tools (with hard anti-self-approval & anti-recursion guardrails), and external ACP CLI workers (`claudeCodeAcp`, `codexAcp`, `geminiAcp`) automatically receive Taksal's loopback MCP server config and `TAKSAL_URL`/`TAKSAL_SESSION_ID` env vars.

### Scriptable CLI (`bin/taksal.mjs`)

```bash
# Background daemon & repo-native workflows / intelligence
node bin/taksal.mjs daemon start --port 4111 --scheduler --sync-github
node bin/taksal.mjs daemon status --json
node bin/taksal.mjs memory list --json
node bin/taksal.mjs personas list --json
node bin/taksal.mjs workflow run feature-parallel-swarm --dry-run --json
node bin/taksal.mjs export 1 --format html --out session-1-replay.html
node bin/taksal.mjs stats --days 7 --json

# Offline SQLite inspection
node bin/taksal.mjs status --json
node bin/taksal.mjs prs --json
node bin/taksal.mjs connectors --json
node bin/taksal.mjs routines --json
node bin/taksal.mjs sessions --search "diff" --status awaiting_approval
node bin/taksal.mjs watch 1 3 4 --json
node bin/taksal.mjs approvals --json

# Live HTTP control against running Taksal server (--url / TAKSAL_URL)
node bin/taksal.mjs sync-github 1 --json
node bin/taksal.mjs run-routine 1 --json
node bin/taksal.mjs pr 1 --title "feat: Pierre 1.7.2 diff review" --auto-commit --json
node bin/taksal.mjs prompt 1 "Add rate-limit unit tests" --json
node bin/taksal.mjs approve 1 --always --json
node bin/taksal.mjs merge 1 --target main --json
```
