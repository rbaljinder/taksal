# Security Policy

Taksal orchestrates local coding agents, Git worktrees, shell commands, and optional external integrations. We treat local machine safety and credential hygiene as first-class invariants.

## Security Model

- **Local loopback by default:** Taksal binds to `127.0.0.1` and is designed as a single-user local workbench. Do not expose an unauthenticated local instance directly to the public internet.
- **Zero-secret database storage:** API keys, GitHub tokens, and Jira/Confluence/Slack/Teams credentials are **never** persisted in SQLite (`taksal.db`). Taksal stores only environment variable names (e.g., `ANTHROPIC_API_KEY`, `SLACK_WEBHOOK_URL`) and reads values from the host environment at execution time.
- **Stripped child process environments:** Worktree terminal commands and diagnostic runners strip secret environment variables before spawning child processes.
- **Path-contained worktree operations:** File reads, writes, diffs, reverts, and conflict resolutions reject path traversal outside the active Git worktree boundary.
- **Approval-gated risky actions:** Destructive Git actions, external pushes, and untrusted commands pause in the **Needs You** approval queue unless explicitly permitted by the operator.
- **Secret redaction:** Known API key patterns are automatically redacted before writing to logs, repo memory (`.taksal/memory.md`), or exported replay reports.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report security issues privately using [GitHub Security Advisories](https://github.com/rbaljinder/taksal/security/advisories/new) on this repository. Include:

1. A clear description of the vulnerability and impact (e.g., path traversal, secret leakage, command injection, SSRF, XSS in exports).
2. Minimal steps to reproduce or a proof-of-concept patch/test.
3. Your Node.js version and operating system.

We aim to acknowledge reports within 72 hours and ship a fix with a regression test as quickly as possible.
