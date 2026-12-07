# Taksal (`0.0.1`)

A local-first, code/diff-focused, multi-repo multi-agent coding IDE & orchestrator built on [**Mistri `1.5.1`**](https://github.com/rbaljinder/mistri) (`@mistriwork/mistri`, `@mistriwork/acp`, `@mistriwork/agent-ui`, `@mistriwork/agent-ui/pierre`) and [**`@pierre/diffs@1.7.2`**](https://diffs.com) (`@pierre/diffs/react` + `@pierre/diffs/edit`).

> **Early Preview (`0.0.1`):** Actively under local testing and iteration. Schema is consolidated into a single migration ([`db/migrations/V1__create.sql`](db/migrations/V1__create.sql)).

## Core Capabilities

| Pillar | Capabilities in Taksal |
| --- | --- |
| **Focused Code & Diff IDE (`@pierre/diffs@1.7.2`)** | Shiki syntax-highlighted **Unified & Side-by-Side Split** diffs (`<PatchDiff>`), live in-place code editing (`@pierre/diffs/edit` `<Editor>`), automatic dark/light theme sync (`useLook().mode`), first-class **Markdown (GFM), `beautiful-mermaid` SVG, HTML, and SVG** preview surfaces, per-file `Open` / `Revert`, inline gutter `+` review comments, **Ripgrep (`rg --json`) cross-repo search** (`⌘⇧F`, regex/case/glob/all-repos + 1-click `Pin` / `Attach Repo`), and **`⌘P` Quick-Open** across files & symbols. |
| **GitHub PR Inspector & Actions/Logs Viewer (`server/github.ts`)** | Pick & watch repositories of interest (`gh repo list` discovery + direct registration), **My PRs (Outbound)**, **Review Queue (Inbound)**, zero-worktree **Inspect PR** drawer (`Overview & Commits | Unified Diff | Threads & Reply`), **Actions & Logs** sub-tab (workflow runs, jobs/steps tree, ANSI-cleaned searchable logs, clickable `file:line` annotations, `Cancel Run`, `Send Failure to Agent`), real `pull/<n>/head` worktree checkout, inline **Submit Review** (`Approve` / `Request Changes` / `Comment`), `To Draft` / `Mark Ready`, **Re-run CI**, **Merge** (`Squash` / `Merge` / `Rebase`), and GitHub Notifications bridged into the Unified Inbox (`⌘I`). |
| **Unified Connectors Hub (`server/connectors.ts`)** | Zero-secret connectors for **Jira, Confluence, Slack, and Microsoft Teams** (stores ONLY `credential_env` env-var names in SQLite — never raw tokens or webhook URLs). Live REST/webhook adapters with offline sandbox fallback, alert routing (`Approvals`, `Routines`, `PRs & CI`), GFM spec previews, **Pin to Session**, and 1-click **Start Worktree Session** (`feat/<key>-<slug>`). |
| **Interactive Browser Preview, Service Presets & Visual QA** | Auto-discovered repo-native service presets (`package.json`, `docker-compose.yml`, `Makefile`, `.taksal/services.json`), session-scoped dev servers & labeled Docker containers (`server/processes.ts`), 1-click **Send Crash Logs to Agent**, loopback-only SSRF-guarded **interactive Playwright preview** (click coordinates, scroll, collapsible Console/Network inspector, full-size gallery lightbox), **Desktop (1280) / Tablet (768) / Mobile (390)** screenshot matrix (`captureSessionViewports`), and **`SPEC.md` verification** (`server/verify.ts`) + **Race Mode Verification Scorecards**. |
| **Live Context Management, Auto-Compaction & `@`-Mentions** | Repo-native rules (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `copilot-instructions.md`) + `.taksal/skills/*/SKILL.md` + MCP plugin discovery (`server/skills.ts`), **live disk re-read** of pinned files & line slices (`path:start-end`), inline composer **`@`-mention autocomplete** (`@diff`, `@pr`, `@verify`, `@process:<name>`, `@file:<path>`, `@skill:<name>`), automatic threshold compaction (`auto_compact_pct`) into structured checkpoints, stale tool-output pruning (`server/efficiency.ts`), split input/cached/output cost telemetry, and role-based model tiering. |
| **Scheduled & Event-Driven Worktree Routines (`server/routines.ts`, `server/scheduler.ts`)** | Safe autonomous routines (`visual_qa`, `ci_triage`, `security_audit`, `cleanup`, `custom`) under explicit `plan`/`ask` modes and hard token budgets, plus an opt-in background scheduler (`npx taksal --scheduler --sync-github` or `taksal scheduler --once --dry-run`) evaluating cron, `on_ci_fail`, and `on_pr_comment` triggers under a rolling 24h token cap. |
| **Live Cluster Studio, Overlap Radar & Multi-Repo Orchestration** | **Live Cluster Studio** (`⌘⇧O`) combining an **Isometric Taksal Forge** (3D bays, live `:PORT`/Docker cubes, clickable `Approve?` bubbles, and **Merge-Conflict Overlap Radar** highlighting colliding files across parallel worktrees) + **Multi-Track Execution Stream**; isolated Git worktrees via `@mistriwork/acp`, multi-repo sessions (`session_workspace`), native Mistri `{ pause }` + `resumeAgentTurn` **"Needs You"** queue, Unified Notification Inbox (`⌘I`), ACP v1 CLI workers (`claudeCodeAcp`, `codexAcp`, `geminiAcp`) with auto-injected Taksal Self-MCP, and multi-provider failover (`withModelFallback`). |

## Architecture on Mistri `1.5.1`

- **Single Consolidated Migration (`db/schema.sql`, `db/migrations/V1__create.sql`)**: 20 SQLite-first / Postgres-ready tables covering repositories, isolated worktrees, multi-repo sessions, messages, approvals, diff comments, processes, context items, visual snapshots, verification runs, routines, GitHub PRs, connectors, and external feed items.
- **Two-Phase Transactional Commands (`commands.ts`)**: 70 commands using Mistri's non-transactional `prepare()` → transactional `handle()` so Git, `gh`, Playwright, REST/webhook, LLM, and ACP I/O never hold SQLite write locks.
- **Full-Bleed IDE (`pages/workbench.page.tsx`, `pages/workbench/*.tsx`)**: Built on `@mistriwork/agent-ui` + `@mistriwork/agent-ui/pierre` with Rolldown code-split Shiki chunks and zero `check:design` warnings.
- **Built-In HTTP & MCP API**: `/api/apps/taksal/v1/$mcp` plus scriptable `--json` CLI (`bin/taksal.mjs`).

## Quick Start (Node >= 24)

```bash
git clone https://github.com/rbaljinder/taksal.git
cd taksal
npm install
npx taksal                          # auto-migrates, registers your repo, and launches Taksal!
npx taksal --scheduler --sync-github # optional: also run background routines & GitHub PR sync
```

Want a guided tour with sample multi-repo diffs, PRs, connectors, and routines?

```bash
npx taksal --demo
```

Taksal starts in local zero-sign-in mode (`auth: { mode: 'local', defaultRole: 'owner' }`) on `http://127.0.0.1:4111` (override with `--port`), auto-migrates SQLite on first run, registers your current Git repository automatically, and displays 1-click **Fresh-Repo Quickstart** cards (*Scan Repo & Generate `SPEC.md`*, *Sync GitHub PRs*, *Start from Jira/Slack*, *Spawn Researcher*, and *Write `.mcp.json`*). You can also launch against any repo on disk with `npx taksal /path/to/your-repo`.

### Live LLM, GitHub & Connector Credentials (Optional)

Taksal includes an offline deterministic coding-agent runner (`taksal-local`) and graceful dry-run fallbacks so every workflow runs with zero API keys. Export any of these environment variables to enable live integrations (never persisted in SQLite):

- **Models / ACP:** `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`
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
