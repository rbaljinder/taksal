# Taksal

[![Docs](https://img.shields.io/badge/Docs-taksal.dev-0f172a.svg)](https://taksal.dev)
[![CI](https://github.com/rbaljinder/taksal/actions/workflows/ci.yml/badge.svg)](https://github.com/rbaljinder/taksal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D22.5-brightgreen.svg)](package.json)

**A command center for parallel coding agents — running directly on your machine.** Run Claude Code, OpenAI Codex, Gemini CLI, and direct API models in isolated Git worktrees, side by side with inline diffs, code review, live previews, approvals, and a GitHub PR cockpit.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/media/workbench-light.webp" />
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/workbench-dark.webp" />
    <img src="docs/media/workbench-dark.webp" alt="Taksal Split Workbench — Assistant thread, multi-repo file tree, and inline code diffs" width="100%" />
  </picture>
</p>

---

## Why Taksal?

Working with coding agents across terminals and branches quickly gets messy: branches collide, diffs scatter across tabs, and risky commands slip past review.

Taksal brings the entire coding loop into one workbench running directly against your repositories:

- **Choose where each session works.** The first session uses your current checkout. Create a separate Git worktree for parallel tasks, sub-agents or model comparisons.
- **Review code where the agent works** — inspect unified or split diffs, leave line-level review comments that go straight back to the agent, stage or revert individual hunks, resolve merge conflicts, and rewind to any turn checkpoint.
- **Use the agents you already have** — works out of the box with your existing **Claude Code**, **OpenAI Codex**, and **Gemini CLI** logins, or with direct Anthropic / OpenAI / Gemini API keys.
- **Built for real repos, not toy demos** — attach multiple repositories to a single session, track GitHub PRs and CI logs, connect Jira / Confluence / Slack / Teams, preview local web apps, and automate recurring routines.
- **Private & zero-secret** — runs on `127.0.0.1` with SQLite, needs no cloud sandbox or extra account, and never stores API keys or tokens in its database.

---

## Quick Start

Requires **Node.js 22.5+** (Node 24 recommended) and **Git**.

```bash
git clone https://github.com/rbaljinder/taksal.git
cd taksal
npm install
npm start                     # launches on http://127.0.0.1:4111
```

Other launch modes:

```bash
npm run app                   # open in a frameless desktop app window (Chrome/Brave/Edge)
node bin/taksal.mjs --demo    # explore with sample multi-repo diffs, PRs, and workflows
node bin/taksal.mjs /path/to/repo   # open directly against any Git repository on disk
```

On first launch, Taksal automatically initializes its local SQLite database, registers your repository, and opens straight into the workbench with no login screen.

### Start a task in another project

Select **New session** to start a supervised task in the current workspace and begin typing. Use the arrow beside it to choose a recent workspace, give the task a title or change the agent and permissions.

Use **Ctrl+;** (**⌘;** on Mac) to switch back to the previous session. Press **Ctrl+K** (**⌘K** on Mac) to find an open task by title or project.

Choose **Open folder** in the Sessions sidebar for a different local project. Browse from your home directory or paste an absolute path or a path starting with `~/`. Choose **Start Session** to work in that repository or plain folder. Leave the title blank to use the folder name.

Choose the checkout root for a Git project. Taksal works directly in the selected folder and leaves your previous session and draft available in the sidebar. To use multiple repositories in the same conversation, choose **Attach repo** instead.

### Return to an older task

Use **Search all tasks** in the sidebar to find a title, folder or phrase from a conversation. From the command palette, type the phrase and press **Ctrl+Enter** (**⌘+Enter** on Mac). Check the path to distinguish projects with the same name. Press **↑** or **↓** to select a result, **Enter** to open it or **Esc** to go back. Archived tasks open for reading. Choose **Restore task** to reply.

New conversations open at the latest reply. **Load earlier messages** keeps your place while fetching older history. **Jump to latest** returns to the newest reply. To download the full conversation, open **More session actions** and choose **Export Session (.md)**.

Taksal remembers your last task, reading position, reply markers and unfinished text in this browser. After an interruption, review the conversation before resending a draft. Recovered follow-ups stay paused until you review them. Select any attachments again.

When two tabs change the same draft, choose **Compare drafts** to keep one version or combine them. If the browser runs out of storage, download the draft before closing the tab. You can also free up space and choose **Retry save**.

The Inbox shows a **+** beside partial counts. Choose **Load more requests** to review older items. Opening a task directly also shows its outstanding approvals.

### Connecting Agents & Credentials

Taksal bundles three coding-agent CLI adapters. You can use an existing CLI login or an API key.

| Agent | How it authenticates |
| --- | --- |
| **Claude Code** | Existing Claude login or `ANTHROPIC_API_KEY` |
| **OpenAI Codex** | Existing Codex login or `OPENAI_API_KEY` |
| **Gemini CLI** | Existing Gemini login or `GEMINI_API_KEY` |

For Codex, open **Setup AI / CLI** and choose **Test Codex**. A detected login stays unverified until the adapter answers a short test prompt. The check uses an empty temporary folder and leaves your draft and selected agent in place. Provider charges may apply. If the adapter rejects the test, run `codex login` and test again.

Optional environment variables (checked live via **Env & Keys** in the sidebar or `node bin/taksal.mjs doctor`, and **never** written to SQLite):

- **Direct API models:** `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`
- **GitHub cockpit:** authenticated `gh` CLI (`gh auth status`) or `GITHUB_TOKEN`
- **Team connectors:** `JIRA_API_TOKEN` (+ `JIRA_EMAIL`), `CONFLUENCE_API_TOKEN`, `SLACK_WEBHOOK_URL`, `TEAMS_WEBHOOK_URL`

---

## Key Features

### 1. Split Workbench, Inline Diff Review & Reversible Checkpoints

Use the layout picker or press **Ctrl+1** for Build, **Ctrl+2** for Review, or **Ctrl+3** for Chat. On macOS use Command in place of Ctrl. Focus a divider and use the arrow keys to resize it, Shift+arrow for larger steps, Home or End for the limits, and Enter to reset it. The workbench remembers your preferred split and temporarily fits it to narrower windows.

**Approve once** applies to one request. To change future requests, choose the permission mode in the composer. Switching to Full access requires confirmation.

- **Assistant + Code/Diff side by side:** Switch cleanly between unified diffs, split diffs, an in-place code editor with symbol outline, a live app preview with runtime error capture (**Send Errors to Agent**), and a **Versioned Session Artifact Canvas** (`html`, `svg`, `csv`, `chart`, `markdown`, `code`).
- **Native turn controls & inline `[n]` citations:** Edit user prompts, retry or fork assistant turns, rate responses (`↑`/`↓`) into `.taksal/turn-feedback.json` for Analytics scorecards, and click inline `[n]` citation pills to jump straight to `file:line` or `.taksal/knowledge/`.
- **Line-level feedback loop & 1-click PR suggestions:** Click any diff line to attach a review comment, batch-address open review threads, or apply GitHub `` ```suggestion `` blocks directly to the active worktree in one click.
- **Granular Git controls & live diff sync:** Stage, unstage, or revert individual hunks; browse commit history, cherry-pick, squash, and inspect inline git blame; resolve merge conflicts block by block; and watch mid-turn agent file writes live.
- **Built-in quality checks & OS sandboxing:** Run worktree diagnostics (`tsc`, linters, or `.taksal/checks.json`), isolate agent `run_shell` commands inside OS sandboxes (`bwrap` / `sandbox-exec`) or Docker/SSH runners, trigger a Pre-PR AI diff review, and rewind any turn with per-turn Git tree checkpoints (`/rewind`).
- **Multimodal input, Split PTY & Zen Focus Mode:** Paste (`⌘V`) or drag-and-drop images/PDFs natively into the composer, run side-by-side persistent PTY terminals (`libghostty-vt`) with secret-redacted scrollback snapshots, and press **`⌘\`** (`Ctrl+\`) for distraction-free Zen Focus Mode.

### 2. Live Cluster Studio, Race Arena & Multi-Agent Workflows
Orchestrate parallel agents across branches with real-time streaming visibility, conflict-overlap alerts before branches collide, and **Side-by-Side Patch Delta** comparisons in the Race Arena before cherry-picking a winner.

<p align="center">
  <img src="docs/media/cluster-studio.webp" alt="Taksal Live Cluster Studio — Isometric Forge and multi-track execution stream with overlap alerts" width="100%" />
</p>

Author reusable multi-agent DAG workflows in `.taksal/workflows/*.json` visually or in code, stream per-wave node progress live, or execute them headlessly in CI.

<p align="center">
  <img src="docs/media/workflows-dag.webp" alt="Taksal Multi-Agent Workflow DAG Builder and Scheduled Routines" width="100%" />
</p>

### 3. Cost Telemetry, Turn Quality Scorecards & Smart Routing
Track token usage, prompt-cache hit rates, per-model turn quality ratings (`↑`/`↓`), and estimated spend, and define repo-native `.taksal/routing.json` policies (in Analytics or the inline **Settings Control Center**) that route roles (`lead`, `coder`, `researcher`, `reviewer`) to the right model tier and step down under budget caps.

<p align="center">
  <img src="docs/media/analytics-routing.webp" alt="Taksal Cost, Efficiency and Smart Routing Policy modal" width="100%" />
</p>

### 4. Repo-Native Memory, Personas & Context Hygiene
- **Persistent project memory (`.taksal/memory.md`):** Capture architecture decisions, gotchas, and conventions that stay versioned with your repo, redact secrets automatically, and inject into every turn.
- **Custom agent personas (`.taksal/personas/*.json`):** Choose from built-in roles or define repo-specific personas with tailored instructions and tool rules.
- **Context packs & live prompt inspector:** Reuse `.taksal/packs/*.json`, auto-load `AGENTS.md` / `CLAUDE.md` / `.cursorrules` / `.taksal/skills/`, and inspect exact token and cacheable-prefix breakdowns.

### 5. GitHub PR Cockpit & Team Connectors

Sync GitHub before merging. Taksal requires an open, approved PR with passing checks, a known commit and zero unresolved review threads. A merge train requires every member to qualify. After confirmation, Taksal checks the live head, base, reviews, checks and threads again. If GitHub cannot confirm a merge, check the remote PR and queue before retrying.

- Track **My PRs**, **Review Queue**, and **Stacked PR** trains (with cascade rebase and merge-gate checks).
- Queue batched inline PR comments, apply GitHub `` ```suggestion `` blocks directly from review thread cards, resolve review threads, inspect Actions job logs with clickable `file:line` annotations, and check out any PR or Issue URL into an isolated worktree.
- Sync tickets, specs, and alerts with **Jira, Confluence, Slack, and Microsoft Teams** — start a worktree branch directly from any ticket.

### 6. App Previews, Versioned Artifacts, Visual Baselines & Shareable Replays
- Auto-discover and run local dev services per worktree with deterministic port allocation and live CPU/memory stats.
- Preview your app interactively with live runtime error capture (`window.onerror`, `unhandledrejection`, `console.error`) + 1-click **Send Errors to Agent**, switch to **Artifacts** to inspect versioned HTML/SVG/CSV/Chart/Markdown outputs, save PNG baselines (`.taksal/baselines/*.png`), and compare regressions with a 3-way **Diff Overlay / Current / Baseline** toggle.
- Export any session as a self-contained, XSS-safe **HTML Replay Report** or Markdown summary to attach to PRs or hand off to teammates.

### 7. Optional Native Desktop Companion (`desktop/`, Tauri v2)
Run Taksal as a native macOS, Linux, or Windows desktop app with system tray status, `taksal://` deep links, `CmdOrCtrl+Shift+T` global summon, and OS notifications for **Needs You** approvals (`npm run check:desktop`).

---

## Scriptable CLI & MCP Server

Everything in the UI is also available from the terminal (`--json` supported everywhere) and over **MCP** so external tools like Claude Code, Cursor, Codex, or Gemini CLI can drive Taksal directly.

```bash
# Run as a background daemon with scheduled routines
node bin/taksal.mjs daemon start --port 4111 --scheduler --sync-github
node bin/taksal.mjs daemon status --json

# Semantic index, LSP, Docker/SSH sandboxes, hooks & onboarding import
node bin/taksal.mjs doctor --json
node bin/taksal.mjs index query "merge queue" --json
node bin/taksal.mjs lsp status --json
node bin/taksal.mjs sandbox probe --json
node bin/taksal.mjs runner list --json
node bin/taksal.mjs hooks list --json
node bin/taksal.mjs import scan --json

# Multi-agent mesh, living spec, Bugbot PR auto-fix, worklists & replays
node bin/taksal.mjs mesh snapshot --json
node bin/taksal.mjs spec show --json
node bin/taksal.mjs autofix plan --pr 12 --json
node bin/taksal.mjs worklist list --json
node bin/taksal.mjs workflow run fix-ci-and-pr --dry-run --json
node bin/taksal.mjs export 1 --format html --out session-1-replay.html
node bin/taksal.mjs stats --days 7 --json

# Connect Claude Code to Taksal over MCP
claude mcp add --transport http taksal http://127.0.0.1:4111/api/apps/taksal/v1/$mcp
# Or print a ready-to-paste stdio .mcp.json for Cursor / Claude Desktop / Codex / Gemini CLI
node bin/taksal.mjs mcp-config
```

---

## Security & Privacy

- **Loopback-only by default:** Binds to `127.0.0.1` with local zero-sign-in mode; preview proxy guards against SSRF outside loopback.
- **Zero secrets in SQLite:** API keys, GitHub tokens, and connector credentials are read from environment variables by name only — never stored in the database or committed to `.taksal/memory.md`.
- **Sandbox-first tool approvals:** Plan mode blocks all writes and shell calls; Sandbox mode allows local worktree edits (optionally isolated inside OS `bwrap`/`sandbox-exec` or Docker containers) while pausing risky operations (`git push`, external commands, repo attach) in a **Needs You** approval queue.
- **Stripped terminal environment:** Child terminal and diagnostic processes run with API keys and secrets stripped from `process.env`.

See [SECURITY.md](SECURITY.md) for our threat model and how to report vulnerabilities.

---

## Development & Verification

```bash
npm install
npm run migrate        # initialize local SQLite schema
npm run check:all      # static, schema, design, security & index checks (Mistri 1.27.0)
npx tsc --noEmit       # strict TypeScript typecheck
npm run check:desktop  # headless Tauri v2 desktop manifest, icon & workflow checks
npm test               # 178 unit & integration tests
npm run build          # prebuilt fast-start dist/ bundle
npm run check:perf     # file-size & bundle performance budget gates
npm run verify:pack    # clean-machine npm pack + isolated CLI smoke test
npm run qa:e2e         # multi-viewport headless Playwright E2E regression suite
```

See [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for codebase layout and contribution guidelines.

---

## License

[MIT](LICENSE) © 2026 [rbaljinder](https://github.com/rbaljinder)

---

*Built with [Mistri][^1] `1.27.0` for the local-first full-stack control plane and agent runtime, and [Pierre Diffs][^2] for syntax-highlighted code diffs and in-place editing.*

[^1]: [Mistri](https://github.com/rbaljinder/mistri) (`@mistriwork/mistri`, `@mistriwork/acp`, `@mistriwork/agent-ui`)
[^2]: [Pierre Diffs](https://diffs.com) (`@pierre/diffs`)
