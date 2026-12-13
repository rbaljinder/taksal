# Taksal Architecture

Taksal is a local-first, full-stack coding workbench backed by SQLite (`taksal.db`) and [versioned migrations](../db/migrations/). The GitHub cockpit stores the synced commit in `github_pr.head_sha`. Inspecting a new commit clears that value until sync verifies its review and thread status.

## High-Level Flow

```mermaid
flowchart LR
  UI["Workbench UI (pages/)"] --> Cmds["Two-Phase Commands (commands.ts, server/commands/)"]
  UI <--> SSE["Live SSE Streams (routes/)"]
  Cmds --> DB["SQLite Store (taksal.db)"]
  Cmds --> WT["Isolated Git Worktrees (server/worktree.ts)"]
  Cmds --> Agents["Native & ACP Agents (server/agent.ts)"]
  Cmds --> Integrations["GitHub & Connectors (server/github.ts, server/connectors.ts)"]
  CLI["CLI & MCP Bridge (bin/taksal.mjs)"] --> DB
  CLI --> Cmds
```

## Core Layers

### 1. Data Model (`db/migrations/`, `resources.ts`)
20 relational tables covering repositories, isolated worktrees, multi-repo sessions, turn messages, approval queues, inline diff comments, managed dev processes, pinned context items, visual snapshots, verification runs, scheduled routines, GitHub PRs, and team connectors.

### 2. Two-Phase Server Commands (`commands.ts`, `server/commands/`)
All I/O-heavy operations split cleanly into:
- **`prepare()`** — runs outside SQLite write transactions for Git operations, LLM turns, diagnostics, and external API calls while streaming live progress events.
- **`handle()`** — commits resulting state atomically to SQLite.

Commands are automatically exposed to the UI, HTTP API, and built-in MCP server (`/api/apps/taksal/v1/$mcp`).

### 3. Domain Modules (`server/`)
- **Worktrees & Git:** `worktree.ts`, `checkpoints.ts`, `conflicts.ts`, `diagnostics.ts`, `terminalRunner.ts`
- **Agents & Intelligence:** `agent.ts`, `providers.ts`, `analytics.ts`, `efficiency.ts`, `memory.ts`, `skills.ts`, `diffReview.ts`, `evals.ts`
- **Automation & Workflows:** `workflows.ts`, `workflowStream.ts`, `routines.ts`, `scheduler.ts`, `daemon.ts`
- **Preview & QA:** `processes.ts`, `verify.ts`, `visualDiff.ts`, `replayReport.ts`
- **Integrations:** `github.ts`, `connectors.ts`, `mcpClient.ts`, `selfMcp.ts`, `doctor.ts`

### 4. Streaming & Webhook Routes (`routes/`)
- `routes/terminal-stream.route.ts` — live worktree terminal stdout/stderr SSE stream
- `routes/workflow-stream.route.ts` — live multi-agent DAG wave/node SSE stream
- `routes/webhooks/github.route.ts` — optional HMAC-SHA256 GitHub webhook receiver

### 5. Workbench UI (`pages/workbench.page.tsx`, `pages/workbench/*.tsx`)
Modular full-bleed workbench featuring split Assistant/Diff views, inline review comments, code editor with symbol outline, Live Cluster Studio, Visual DAG Builder, GitHub PR Cockpit, Connectors Hub, Cost & Smart Routing Analytics, and bottom drawers (Approvals, Processes, Verify, Terminal).

### 6. Repo-Native State (`.taksal/`)
Version-controllable per-repository configuration:
- `.taksal/memory.md` & `memory.json` — persistent, secret-redacted project memory
- `.taksal/personas/*.json` — custom agent personas
- `.taksal/workflows/*.json` — reusable multi-agent DAG templates
- `.taksal/routing.json` — role-to-tier Smart Routing and budget step-down policy
- `.taksal/baselines/*.png` — visual regression PNG baselines
- `.taksal/checks.json` — custom worktree diagnostic commands
- `.taksal/packs/*.json` & `.taksal/skills/*/SKILL.md` — reusable context packs and skills
