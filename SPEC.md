# Taksal Workbench — Code & Runtime Verification Spec

This repo-native specification pairs **close code inspection** (Pierre multi-repo diffs, worktree hygiene) with **automated runtime & multi-viewport visual verification**.

## Core Files Under Review
- `pages/workbench.page.tsx` — Primary Code/Diff + Agent Chat + Processes/Verify workbench
- `pages/workbench/AppPreviewPane.tsx` — Built-In Browser Preview & Multi-Viewport Visual Gallery
- `server/processes.ts` — Deterministic per-worktree port allocation & Docker container tracking
- `server/verify.ts` — Multi-viewport Playwright screenshot matrix & spec verification runner
- `server/skills.ts` — Repo-native skill/plugin discovery & live context budget compaction

## Acceptance Criteria
- [ ] `cmd: git status --short` — Worktree responds cleanly and tracks active modifications
- [ ] `preview: / @ desktop,tablet,mobile` — Built-in preview renders cleanly across Desktop (1280), Tablet (768), and Mobile (390) with 0 console errors
- [ ] Code diff contains zero leaked API keys or unapproved external mutations
- [ ] Every session process tears down cleanly when the session stops
