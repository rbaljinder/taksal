# Changelog

All notable changes to **Taksal** are documented in this file.

## [0.2.0] — Unreleased (Prepared on `main`)

### Platform & Architecture
- Upgraded core runtime to **Mistri `1.12.0`** (`@mistriwork/mistri`, `@mistriwork/agent-ui`, `@mistriwork/acp`) and **`@pierre/diffs@^1.7.3`**.
- **Real Interactive PTY Terminal with Server-Side `libghostty-vt` (`node-pty` + `libghostty-vt-node` + `@xterm/xterm`):** Multi-tab persistent pseudo-TTY worktree shells (`/pty-stream`, `/pty-input`, `PtyTerminalCanvas.tsx`) powered by Ghostty's VT100 engine (`libghostty-vt` WASM) on the server for canonical zero-flicker reconnect snapshots, line reflow on resize, global + per-workspace tab caps with process-exit VT disposal, 1-click **Send Screen → Agent**, and a live **`read_terminal_screen`** coding-agent tool.
- Modularized `commands.ts` (7,716 → 3,069 lines) into focused domain modules under `server/commands/`.
- Extracted `BottomDrawerShell.tsx`, `WorkbenchBottomDrawer.tsx`, `SessionCrudModals.tsx`, `DiffReviewHeaderBar.tsx`, `MobileWorkspaceNav.tsx`, `useWorkbenchShortcuts.ts`, `useWorkbenchCommandPalette.ts`, `useWorkbenchInboxAlerts.ts`, `useWorkbenchIntelligence.ts`, `useWorkbenchCodeIntelActions.ts`, `useWorkbenchGovernanceActions.ts`, and `workbenchCss.ts` out of `pages/workbench.page.tsx`.
- **Last-Mile Composer, Editor & Kanban Wiring (Wave 67):** Wired first-class `@codebase` (auto-pinning top BM25 + import-graph files) and `@spec` (`.taksal/spec.md`) mentions in `ComposerDock.tsx`, **Tab Suggest** inline completion preview/insert in `CodeOutlineStrip.tsx`, and **`Host | Docker | SSH`** sandbox target selection directly in `WorklistModal.tsx`.
- **Security, Symlink & Concurrency Hardening (Wave 70):** Enforced `lstatSync` + `realpathSync` symlink-escape protection in `server/codeIndex.ts` and `server/lspClient.ts`, hardened Docker bind-mount colon/newline injection guards and SSH runner `identityFile`/`remoteWorkdir` validation, verified zero-secret child env scrubbing on repo lifecycle hooks, and expanded `scripts/qa-e2e.mjs` across Waves 59–67 surfaces.
- Wired Mistri `1.12.0` live cross-resource search (`GET /api/search`) into `⌘K` (`Jump · Sessions`, `Jump · Worktrees`, `Jump · Pull Requests`).
- Upgraded live multi-window presence (`useLiveSessionPresence.ts`) to heartbeat Mistri `/api/live/presence` alongside `BroadcastChannel`, plus a collaborative soft-lock warning banner in `ComposerDock.tsx` with 1-click **Fork Session**.
- Upgraded `taksal doctor` and added `taksal deploy-verify` wrapping `mistri deploy verify --local` with Fly.io and Kubernetes readiness probes.

### Autonomous Workflows, Guardrails, Lifecycle Hooks & Onboarding
- **Agent-to-Agent Mesh Mailbox, Advisory Hotspot File Leases & Sequential Merge Queue (`server/agentMesh.ts` + Cluster Studio `Mesh & Locks`):**
  - Peer-to-peer typed mailbox (`.taksal/mailbox.json`, `send_agent_message` / `read_agent_mailbox` tools + automatic `beforeTurn` unread injection).
  - Advisory single-writer hotspot leases (`.taksal/locks.json`, `claim_file_lease` tool + deterministic `beforeTool` conflict enforcement on `write_file`/`edit_file`).
  - Sequential FIFO verified merge queue (`.taksal/merge-queue.json`) with `git merge-tree --write-tree` conflict probing, optional test gating with automatic rollback, and `taksal mesh` CLI parity.
- **Visual Kanban Command Board (`WorklistModal.tsx`):** Upgraded `.taksal/worklist.json` into a 4-lane drag-and-drop board (`Queued`, `Running`, `Done / PR Ready`, `Blocked / Failed`) with Draft PR badges, retry counts, 1-click lane moves, `Run Queue ▶`, and `Kanban | List` toggle.
- **Preview Click-to-Edit DOM Element Picker (`AppPreviewPane.tsx` + `previewDomPicker.ts`):** Toggle **Pick Element** in HTML preview to highlight and click any rendered node, capturing its CSS selector, size, text, `data-*` attributes, computed styles, and console errors straight into the active chat composer.
- **Programmable Agent Lifecycle Hooks (`.taksal/hooks.json`):** Deterministic repo-native hook engine (`server/hooks.ts`) wired into `SessionStart`, `PreToolUse`, `PostToolUse`, `Stop`, and `SubagentStop` with structured JSON stdin/stdout (`allow`/`block`/`additionalContext`), exit-code-2 blocking, 1-click presets + Dry-Run Test in Settings, and `taksal hooks [list|install|test]` CLI.
- **Zero-Friction Rules & CLI Session Importer (`server/onboardingImport.ts`):** 1-click discovery and import of `.cursor/rules/*.mdc`, `.cursorrules`, `CLAUDE.md`, `AGENTS.md`, Copilot instructions, and secret-redacted local `~/.claude` / `~/.codex` CLI sessions (`Settings` + `taksal import [scan|rules]`).
- **Composer Voice Dictation:** Native browser `SpeechRecognition` voice-to-prompt mic toggle inside `ComposerDock.tsx`.
- **Workspace Knowledge Base (`.taksal/knowledge/`):** Store repo-native `.md`, `.txt`, and `FlateDecode` `.pdf` specs with verifiable numbered citations (`[1] .taksal/knowledge/...`) and 1-click **Pin Citation** inside **Context & Skills → Knowledge**.
- **Multimodal Vision & PDF Attachments:** Paste or drag-drop PNG, JPEG, WebP, GIF, and **PDF** specs directly into the composer with magic-byte signature validation.
- **Edit & Approve:** Inline `Edit` / `Run Edited` command override on `Needs You` approval cards.
- **Repo-Native Permission Rules (`.taksal/permissions.json`):** Enforce `allow` / `ask` / `deny` command and path rules deterministically in `server/agent.ts` and the inline Settings editor.
- **Autonomous Worklist Agent Factory (`.taksal/worklist.json`):** Enqueue tasks and run unattended sequential batches (`Run Queue ▶` or `taksal worklist run`) with `.taksal/permissions.json` guardrails, daily USD spend caps, automatic failing-test retry-fix loops (`maxTestRetries`), deterministic branch slugs, and Draft PR creation hooks.
- **Headless CLI Parity:** Added `taksal ask`, `taksal handoff`, `taksal deploy-verify`, `taksal worklist`, `taksal hooks`, `taksal import`, `taksal mesh`, `taksal index`, `taksal sandbox`, `taksal lsp`, `taksal runner`, `taksal autofix`, and `taksal spec` subcommands.
- **Living Shared Spec (`.taksal/spec.md`) & Multiplayer Collaborative Thread Steering (`server/livingSpec.ts`, `server/multiplayerSteering.ts`):** Sync shared Goals, API/type contracts, and live Acceptance Checklists across parallel Cluster Studio agents (`update_living_spec` tool + `beforeTurn` injection), and let co-reviewers queue secret-redacted steering notes directly into the next agent turn from `ComposerDock.tsx`.
- **Automated PR Review-Comment Auto-Fixer ("Bugbot" Loop) & Remote SSH / VM Runners (`server/prAutoFixer.ts`, `server/remoteRunner.ts`):** Classify unresolved GitHub PR threads into prioritized actionable fixes vs. questions (`Bugbot Plan` in GitHub Cockpit), format verifiable commit+test replies, and execute worklist/test suites on hardened Remote SSH/VM targets (`.taksal/runners.json`) in addition to local & Docker sandboxes.

### Code Intelligence, LSP, Diffs, Sandboxing & Live Testing
- **Real Stdio LSP Client Bridge, Safe Cross-File Symbol Rename & Inline Tab Completion (`server/lspClient.ts`, `server/inlineComplete.ts`):** JSON-RPC 2.0 `Content-Length` stdio LSP client (`typescript-language-server`, `pyright-langserver`, `gopls`, `rust-analyzer`), word-boundary-safe cross-file symbol rename preview/apply right inside `CodeOutlineStrip.tsx` (`preview_symbol_rename` tool), and symbol-aware fast-tier inline Tab completions.
- **Hybrid BM25 + Import-Graph Semantic Codebase Index (`server/codeIndex.ts` + `Search → Semantic`):** Incremental mtime/size-cached `.taksal/code-index.json` supporting TS/JS/Python/Go/Rust symbols, CamelCase/snake_case BM25 ranking, symbol-name & filename boosts, reverse-import centrality (`imported by N`), and the **`search_codebase_semantic`** coding-agent tool.
- **Go-to-Definition, Hover Signature & Caller Graph (`CodeOutlineStrip.tsx` + `resolve_symbol_definition`):** Clicking any symbol in the editor Outline resolves its exact definition, verbatim signature + JSDoc, and reverse importer callers inline with 1-click **Jump to Def** and **Find Refs**.
- **Optional Hardened Docker Worktree Sandbox (`server/dockerSandbox.ts` + `taksal sandbox`):** Ephemeral capability-dropped container runner (`--cap-drop=ALL`, `--security-opt=no-new-privileges`, `--network=none`, memory/CPU/PID limits, zero host secrets) strictly mounted to the isolated Git worktree, wired into autonomous worklist test runs (`sandboxMode: 'docker'`).
- **Optional Native Desktop Shell Scaffold (`desktop/`):** Thin opt-in Tauri v2 desktop wrapper launching Taksal's local prebuilt server with system tray controls and zero browser chrome.
- **Diff Scope Switcher (`Working` / `Staged` / `vs Base`):** Integrated directly into the Changed files rail (`ReviewFileTree.tsx`).
- **Live Streaming Test Runner (`Tests` Tab):** Auto-detects `node --test`, `vitest`, `jest`, `pytest`, `go test`, and `cargo test`, streams live stdout/stderr over `/taksal/terminal-stream` SSE with a **Stop** button, and provides a 1-click **Fix Failing Test →** composer loop.
- **Per-Hunk AI Actions, Related-Import Pinning & Chat Patch Apply:** Added per-hunk `Explain`/`Test` triggers, related-import pinning suggestions, cross-file symbol references, and 1-click **Apply Patch to Worktree** buttons on fenced diff blocks.
- **Session Handoff (`.taksal-handoff.md`), Atomic Multi-Repo Git Sync & Live PR Proof Body Sync.**

### UX, Mobile PWA, Accessibility & Reporting
- **Wave 71 UI/UX Craft Pass (Light + Dark Parity):** Upgraded **Settings & Appearance** (`SettingsModal.tsx`) into a 2-column category sidebar (`Appearance`, `Permissions`, `Lifecycle Hooks` with 2×2 preset cards, `Import Rules`, and `Sandboxes & SSH` with an aligned 3-column SSH runner form and pinned footer); refined **Agent Command Board / Kanban** (`WorklistModal.tsx`) with a split two-row toolbar, frameless dot-badged lanes with dashed dropzones, semantic sandbox badges, and runtime status footer; replaced nested boxes in **Cluster Studio Mesh & Living Spec** (`ClusterMeshPanel.tsx`) with a hairline-divided 3-column grid and amber-tinted active hotspot leases; and added full `↑↓` / `Enter` / `Tab` / `Escape` keyboard navigation and semantic detail tinting to the `@codebase` / `@spec` mention popover in `ComposerDock.tsx`.
- **Mobile/Tablet PWA Companion (`<= 900px`):** Single-pane switching with bottom tab bar (`Sessions`, `Chat`, `Diff`, `Needs You`) and `0px` horizontal overflow verified at `390×844`.
- **WCAG AA Focus Rings & ARIA Live Region** + Turn-Complete Audio Chime & OS Alerts.
- **Analytics & Exports:** Added Mistri `<BudgetMeter />`, `.xlsx`/`.csv`/`.ndjson` exports, and **Engineering Digest (`.md`)** report generation.
- **Frecency Command Palette (`⌘K`)**, Responsive Diff Change-Density Minimap, and Interactive Visual Regression Curtain Slider.

## [0.1.0] — 2026-12-10
- Initial public release of Taksal with isolated Git worktrees, Pierre inline diff review, parallel Race mode, multi-agent DAG workflows, Cluster Studio, GitHub PR Cockpit, Connectors Hub, and prebuilt fast-start `dist/` bundle.
