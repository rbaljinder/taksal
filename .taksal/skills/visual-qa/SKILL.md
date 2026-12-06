---
name: visual-qa
description: Capture Desktop (1280), Tablet (768), and Mobile (390) screenshots of the active session app and verify zero console or network errors alongside the code diff.
---

# Visual QA & Code Verification Workflow

1. Inspect the active diff with `git_diff` so visual changes stay grounded in the exact modified files.
2. Call `capture_preview` across `["desktop", "tablet", "mobile"]` to capture live PNG screenshots and console/network diagnostics from the session's isolated loopback port.
3. If any console error, failed 4xx/5xx request, or layout overflow appears, trace it back to the source file, apply the minimal fix, and re-verify before handing off to review.
