# Taksal

A local-first, code/diff-focused, multi-repo multi-agent coding IDE & orchestrator built on [**Mistri `1.4.2`**](https://github.com/rbaljinder/mistri) (`@mistriwork/mistri`, `@mistriwork/acp`, `@mistriwork/agent-ui`, `@mistriwork/agent-ui/pierre`) and [**`@pierre/diffs@1.7.2`**](https://diffs.com) (`@pierre/diffs/react` + `@pierre/diffs/edit`), combining **Superset (Paradev)**, **T3 Code**, and **Herder**.

## Core Capabilities

| Pillar | Capabilities in Taksal |
| --- | --- |
| **Focused Code & Diff IDE (`@pierre/diffs@1.7.2`)** | Real Shiki syntax-highlighted **Unified & Side-by-Side Split** diffs (`<PatchDiff>`), live in-place code editing (`@pierre/diffs/edit` `<Editor>`), automatic dark/light theme sync (`useLook().mode`), full-width Review toggle (`⌘\`), per-file `Open` / `Revert` (`revertWorktreeFile`), inline gutter `+` comments & line-range add-to-chat, and `.patch` copy. |
| **GitHub PR & CI Workflow (`server/github.ts`)** | Pinned **GitHub PR & CI bar** showing ahead/behind tracking, clickable PR link & review decision, expandable CI check rollup, one-click `Sync PR & CI` (importing GitHub PR review comments as `[GH @author]` inline comments with `Send to agent`), `Open PR` / **`Open Linked Multi-Repo PRs`** (auto-cross-referencing sibling PRs), and `Fix Failing CI` (pulling `gh run view --log-failed` tail into the composer). |
| **Live Multi-Session Observer & Subagents** | Search across sessions, subagents, repos, branches, and message transcripts (`searchSessions`), filter chips (`All · Running · Needs You · Pinned · Archived`), inline **Rename** (title + role) for any session or subagent (`renameSession`), Pin & Archive (`togglePinSession` / `archiveSession`), **Live Fleet Observer** (`Observe` tab + split Watch drawer monitoring up to 4 concurrent streaming sessions with inline **Approve / Deny / Steer**), and parent/child subagent rollup bars. |
| **First-Class Multi-Repo Sessions (`session_workspace`)** | Start sessions across multiple repositories upfront (`startSession` `extra_repository_ids`) OR grow into multiple repos mid-session (`+ Add Repo` / `attachWorkspaceToSession` or agent-initiated, approval-gated `attach_repository`). Multi-repo **Repo Scope Bar** (`All Repos` or per-repo), scoped multi-repo agent tools (`repo?: string`), cross-repo search (`searchSessionWorkspaces`, `⌘⇧F`), and coordinated linked multi-repo PRs (`createMultiRepoPRs`). |
| **Superset + T3 Code + Herder Foundations** | Isolated Git worktrees via `@mistriwork/acp` (`createWorktreeSandbox`), parallel **Race Mode** (`launchRace` + `<RaceCompare>` + **Merge Winner**), native Mistri `beforeTool` `{ pause }` + `resumeAgentTurn` **"Needs You"** queue (`Always allow` + `Approve All`), ACP v1 CLI workers (`claudeCodeAcp`, `codexAcp`, `geminiAcp`), session forking (`forkSession`), multi-provider failover (`withModelFallback`), built-in HTTP + MCP API (`/api/apps/taksal/v1/$mcp`), and read/write `--json` CLI (`bin/taksal.mjs`). |

## Architecture on Mistri `1.4.2`

- **Schema & Migrations (`db/schema.sql`, `db/migrations/V1__create.sql`, `V2__multi_repo_and_sessions.sql`)**: 11 SQLite-first / Postgres-ready tables including `session_workspace` (N:M multi-repo bindings) and `session.pinned` / `session.archived`.
- **Two-Phase Transactional Commands (`commands.ts`)**: 35 commands using Mistri `1.4.2`'s non-transactional `prepare()` → transactional `handle()` so Git, `gh`, search, LLM, and ACP I/O never hold SQLite write locks.
- **Full-Bleed IDE (`pages/workbench.page.tsx`, `pages/workbenchHelpers.ts`)**: Built on `@mistriwork/agent-ui` + `@mistriwork/agent-ui/pierre` with Rolldown code-split Shiki chunks and zero design warnings.
- **Server Runtimes (`server/agent.ts`, `server/github.ts`, `server/worktree.ts`, `server/providers.ts`, `server/evals.ts`)**: Strictly public `@mistriwork/mistri/agents` and `@mistriwork/acp` entry points.

## Quick Start (Node >= 24)

```bash
npm install
npm run migrate
npm run seed:domain
npm run check:design
npm test
npm run dev
```

Taksal starts in local zero-sign-in mode (`auth: { mode: 'local', defaultRole: 'owner' }`) and opens directly into the Code & Diff Workbench.

### Live LLM & ACP Workers (Optional)

Taksal includes an offline deterministic coding-agent runner (`taksal-local`) so every workflow works with zero API keys. Set any combination of `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `OPENAI_API_KEY` to drive live models and ACP v1 workers with automatic cooldown failover.

### Scriptable CLI (`bin/taksal.mjs`)

```bash
# Offline SQLite inspection & session watch
node bin/taksal.mjs status --json
node bin/taksal.mjs sessions --search "diff" --status awaiting_approval
node bin/taksal.mjs watch 1 3 4 --json
node bin/taksal.mjs approvals --json
node bin/taksal.mjs workspaces --json

# Live HTTP control against running Taksal server (--url / TAKSAL_URL)
node bin/taksal.mjs rename 2 "Security diff auditor" --role reviewer --json
node bin/taksal.mjs attach-repo 1 2 --branch feat/shared-auth --alias mistri --json
node bin/taksal.mjs detach-repo 1 4 --json
node bin/taksal.mjs pr 1 --title "feat: Pierre 1.7.2 diff review" --auto-commit --json
node bin/taksal.mjs sync-pr 1 --json
node bin/taksal.mjs prompt 1 "Add rate-limit unit tests" --json
node bin/taksal.mjs steer 1 "Keep diffs minimal" --json
node bin/taksal.mjs approve 1 --always --json
node bin/taksal.mjs fork 1 --title "Alt architecture" --worktree --mode plan --json
node bin/taksal.mjs search 1 "createWorktreeSandbox" --json
node bin/taksal.mjs revert 1 src/scratch.ts --json
node bin/taksal.mjs merge 1 --target main --json
```
