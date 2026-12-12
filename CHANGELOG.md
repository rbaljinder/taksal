# Changelog

All notable changes to **Taksal** are documented in this file.

## [0.2.0] — Unreleased (Prepared on `main`)

### Platform & Architecture
- Upgraded core runtime to **Mistri `1.12.0`** (`@mistriwork/mistri`, `@mistriwork/agent-ui`, `@mistriwork/acp`) and **`@pierre/diffs@^1.7.3`**.
- Modularized `commands.ts` (7,716 → 3,069 lines) into focused domain modules under `server/commands/`.
- Extracted `BottomDrawerShell.tsx`, `SessionCrudModals.tsx`, `DiffReviewHeaderBar.tsx`, `MobileWorkspaceNav.tsx`, `useWorkbenchShortcuts.ts`, `useWorkbenchCommandPalette.ts`, `useWorkbenchInboxAlerts.ts`, and `workbenchCss.ts` out of `pages/workbench.page.tsx`.
- Wired Mistri `1.12.0` live cross-resource search (`GET /api/search`) into `⌘K` (`Jump · Sessions`, `Jump · Worktrees`, `Jump · Pull Requests`).
- Upgraded live multi-window presence (`useLiveSessionPresence.ts`) to heartbeat Mistri `/api/live/presence` alongside `BroadcastChannel`, plus a collaborative soft-lock warning banner in `ComposerDock.tsx` with 1-click **Fork Session**.
- Upgraded `taksal doctor` and added `taksal deploy-verify` wrapping `mistri deploy verify --local` with Fly.io and Kubernetes readiness probes.

### Autonomous Workflows, Guardrails, Knowledge Base & Multimodal
- **Workspace Knowledge Base (`.taksal/knowledge/`):** Store repo-native `.md`, `.txt`, and `FlateDecode` `.pdf` specs with verifiable numbered citations (`[1] .taksal/knowledge/...`) and 1-click **Pin Citation** inside **Context & Skills → Knowledge**.
- **Multimodal Vision & PDF Attachments:** Paste or drag-drop PNG, JPEG, WebP, GIF, and **PDF** specs directly into the composer with magic-byte signature validation.
- **Edit & Approve:** Inline `Edit` / `Run Edited` command override on `Needs You` approval cards.
- **Repo-Native Permission Rules (`.taksal/permissions.json`):** Enforce `allow` / `ask` / `deny` command and path rules via `server/permissions.ts` and the inline Settings editor.
- **Autonomous Worklist Agent Factory (`.taksal/worklist.json`):** Enqueue tasks and run unattended sequential batches (`Run Queue ▶` or `taksal worklist run`) with `.taksal/permissions.json` guardrails, daily USD spend caps, automatic failing-test retry-fix loops (`maxTestRetries`), deterministic branch slugs, and Draft PR creation hooks.
- **Headless CLI Parity:** Added `taksal ask`, `taksal handoff`, `taksal deploy-verify`, and `taksal worklist [list|add|run]` subcommands.

### Code Intelligence, Diffs & Live Testing
- **Diff Scope Switcher (`Working` / `Staged` / `vs Base`):** Integrated directly into the Changed files rail (`ReviewFileTree.tsx`).
- **Live Streaming Test Runner (`Tests` Tab):** Auto-detects `node --test`, `vitest`, `jest`, `pytest`, `go test`, and `cargo test`, streams live stdout/stderr over `/taksal/terminal-stream` SSE with a **Stop** button, and provides a 1-click **Fix Failing Test →** composer loop.
- **Per-Hunk AI Actions, Related-Import Pinning & Chat Patch Apply:** Added per-hunk `Explain`/`Test` triggers, related-import pinning suggestions, cross-file symbol references, and 1-click **Apply Patch to Worktree** buttons on fenced diff blocks.
- **Session Handoff (`.taksal-handoff.md`), Atomic Multi-Repo Git Sync & Live PR Proof Body Sync.**

### UX, Mobile PWA, Accessibility & Reporting
- **Mobile/Tablet PWA Companion (`<= 900px`):** Single-pane switching with bottom tab bar (`Sessions`, `Chat`, `Diff`, `Needs You`) and `0px` horizontal overflow verified at `390×844`.
- **WCAG AA Focus Rings & ARIA Live Region** + Turn-Complete Audio Chime & OS Alerts.
- **Analytics & Exports:** Added Mistri `<BudgetMeter />`, `.xlsx`/`.csv`/`.ndjson` exports, and **Engineering Digest (`.md`)** report generation.
- **Frecency Command Palette (`⌘K`)**, Responsive Diff Change-Density Minimap, and Interactive Visual Regression Curtain Slider.

## [0.1.0] — 2026-12-10
- Initial public release of Taksal with isolated Git worktrees, Pierre inline diff review, parallel Race mode, multi-agent DAG workflows, Cluster Studio, GitHub PR Cockpit, Connectors Hub, and prebuilt fast-start `dist/` bundle.
