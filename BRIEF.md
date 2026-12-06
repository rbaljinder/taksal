# Brief: Taksal

Status: approved by user on 2026-12-05

## What I heard

- **Purpose:** A multi-agent coding control plane built on Mistri that combines the best of Superset (parallel isolated Git worktrees, inline diff review with comment-to-agent feedback, race mode), T3 Code (fast streaming workbench, mid-thread model switching, Plan/Ask/Auto permission modes), and Herder (hierarchical sub-agents, "Needs You" approval queue, mid-flight steering, provider failover, and scriptable CLI/MCP).
- **People and roles:** Single workspace with three roles: `owner` (full control including provider accounts, repositories, and archiving), `operator` (creates workspaces, runs/steers coding agents, spawns sub-agents, approves/denies gated tool calls, reviews diffs, commits), and `viewer` (read-only access to dashboards, sessions, diffs, and audit logs).
- **Tenancy:** One organization / personal workspace.
- **Domain:** Repositories (`repository`), provider/model failover accounts (`provider_account`), isolated Git worktree workspaces (`workspace`), coding-agent sessions & hierarchical sub-agents (`session`), durable turn/reasoning/steering messages (`message`), gated tool approval requests (`approval`), and inline diff review comments (`diff_comment`).
- **Rules and journeys:**
  - Plan mode refuses all file writes and shell execution; Ask mode parks writes/shell commands into the `approval` queue until an operator or owner approves them; Auto mode executes safe worktree operations directly and only gates destructive commands.
  - Cannot archive a workspace while it still has running or awaiting-approval sessions.
  - Cannot approve or deny an approval request that has already been decided.
  - Cannot commit a workspace with zero changed files or in archived state.
  - Core journeys: (1) Spin up isolated worktree workspace -> run coding agent turn -> approve gated tool call -> review diff -> comment -> commit; (2) Launch parallel Race sessions across two models and compare diffs; (3) Spawn a read-only `researcher` or `reviewer` sub-agent from a lead session and steer it mid-flight.
- **Data:** New SQLite database (`taksal.db`, Postgres-ready `schema.sql`), seeded with believable engineering repositories, provider failover accounts, parallel workspaces, active sessions with sub-agents, pending approvals, and diff comments.
- **Outside world:** Built-in Mistri HTTP API & MCP server exposure (so external agents/scripts can drive Taksal) plus a local `--json` CLI (`bin/taksal.mjs`) and optional local CLI-agent adapter (Claude Code / Codex) alongside native `@mistriwork/mistri/agents` providers (Anthropic, OpenAI, Google Gemini, OpenAI-compatible, and offline demo fallback).
- **Look and feel:** `signal` (Swiss dot-matrix field, Geist Mono headings and figures over Inter, inverted-ink primary buttons and telemetry accents), comfortable density, dark and light mode, desktop + phone responsive.
- **Locale:** English, USD, ISO dates.

Assumed, not asked (strike what is wrong): Single workspace (`owner`, `operator`, `viewer`), SQLite to start, `signal` look, both native `@mistriwork/mistri/agents` and optional CLI worker adapters.

## What I will build

**Schema**

- `repository`: name, slug (unique), local_path, default_branch, setup_script, remote_url, active
- `provider_account`: name, provider (`anthropic|openai|google|openai_compatible|cli_claude|cli_codex`), model_id, base_url, api_key_env, priority, status (`ready|rate_limited|disabled`), cooldown_until, requests_used, tokens_used
- `workspace`: repository, name, branch (unique), base_branch, worktree_path, status (`provisioning|ready|running|needs_review|merged|archived`), files_changed, insertions, deletions, diff_summary, pr_url, created_at
- `session`: workspace, parent_session (optional self-ref for sub-agents), title, agent_role (`lead|coder|researcher|reviewer|cli_worker`), permission_mode (`plan|ask|auto`), provider_account, model_override, race_group, status (`idle|running|awaiting_approval|completed|failed|stopped`), turns_count, tokens_used, last_error, created_at, updated_at
- `message`: session, role (`user|assistant|steer|tool|system`), content, reasoning, tool_name, model_used, tokens, created_at
- `approval`: session, workspace, tool_name, command_preview, risk_level (`low|medium|high`), status (`pending|approved|denied|expired`), decision_note, decided_by, created_at, decided_at
- `diff_comment`: workspace, session, file_path, line_number, body, status (`open|sent_to_agent|resolved`), created_at

**Screens**

1. **Overview**: Telemetry figures (Active Workspaces, Needs You Approvals, Active Agents, Tokens Used), pending approvals queue, and recent workspaces/sessions.
2. **Workbench** (`pages/workbench.page.tsx`): Free-form control plane combining the Needs You approval bar, session & sub-agent tree, live prompt/steer/model-switch/spawn controls, conversation & reasoning feed, and inline diff viewer with comment-to-agent.
3. **Workspaces**: Isolated Git worktrees with segments, diff stats, and one-click actions (Refresh diff, Start session, Commit, Archive).
4. **Sessions**: Root threads, hierarchical sub-agents, and Race groups with mid-thread model switching, steering, and sub-agent spawning.
5. **Approvals**: Herder-style "Needs You" gate queue with risk level, command preview, and Approve/Deny actions.
6. **Repositories**: Registered repos with setup scripts, worktree creation, and Race launcher.
7. **Providers**: Multi-provider failover pool with priority, rate-limit status, token telemetry, and cooldown reset.
8. **Diff comments**: Line-level code review feedback linked to workspaces and sessions.

**Commands**

- `createWorkspace` on `repository`: Provisions an isolated Git worktree and branch. Refuses if repository is inactive or branch name already exists.
- `launchRace` on `repository`: Spins up two parallel workspaces and sessions comparing two models on the same prompt. Refuses if repository is inactive or fewer than two ready providers exist.
- `refreshDiff` on `workspace`: Scans live Git status/diff in the worktree and updates stats and diff summary. Refuses if workspace is archived.
- `commitWorkspace` on `workspace`: Stages and commits changes in the worktree. Refuses if archived or no files changed.
- `archiveWorkspace` on `workspace`: Removes the worktree and archives the workspace. Refuses if any session in the workspace is still running or awaiting approval.
- `startSession` on `workspace`: Creates a new root coding-agent session on the workspace. Refuses if workspace is archived.
- `sendPrompt` on `session`: Runs a coding-agent turn via `@mistriwork/mistri/agents` (with worktree `SandboxAdapter` and `withModelFallback`), persisting messages, reasoning, tool calls, and any pending approvals. Refuses if session is awaiting approval or stopped.
- `steerSession` on `session`: Appends a mid-flight steering directive applied at the next turn. Refuses if session is completed or stopped.
- `switchModel` on `session`: Switches provider account, model override, or permission mode (`plan`/`ask`/`auto`) mid-thread. Refuses if chosen provider account is disabled.
- `spawnSubagent` on `session`: Spawns a child `researcher`, `coder`, or `reviewer` session linked to the parent and runs its delegated prompt. Refuses if session is stopped or nesting depth exceeds limit.
- `stopSession` on `session`: Halts an active or waiting session. Refuses if already stopped or completed.
- `approveRequest` on `approval`: Approves a pending tool gate, executes the approved worktree action, and resumes the session. Refuses if not pending.
- `denyRequest` on `approval`: Denies a pending tool gate with a reason and returns control to the session. Refuses if not pending.
- `sendCommentToAgent` on `diff_comment`: Sends an inline diff comment directly to the workspace's active session as review feedback. Refuses if comment is already resolved or workspace has no active session.
- `resetCooldown` on `provider_account`: Clears rate-limit status and cooldown timestamp back to ready. Refuses if account is disabled.

**Roles and access**

| Role | Reads | Writes | Runs |
| --- | --- | --- | --- |
| `viewer` | all | none | none |
| `operator` | all | workspace, session, message, diff_comment | createWorkspace, launchRace, refreshDiff, commitWorkspace, startSession, sendPrompt, steerSession, switchModel, spawnSubagent, stopSession, approveRequest, denyRequest, sendCommentToAgent |
| `owner` | all | all | all commands (extends `operator`, plus archiveWorkspace, resetCooldown) |

**Theme direction:** `signal` look — Swiss dot-matrix precision, Geist Mono telemetry figures and branch/tool badges, crisp high-contrast dark & light modes, feeling like a real mission-control console for parallel coding agents.

**Not in this build:** Multi-machine remote mTLS daemon relay (single host + built-in HTTP/MCP API covers local & remote access first); Slack/Telegram chat bots (can be wired later via `bindAgentChannel`).

## Machine block

```json mistri-brief
{
  "app": { "name": "Taksal", "theme": "signal", "logo": "terminal" },
  "entities": {
    "repository": {
      "name": "text!",
      "slug": "text! unique",
      "local_path": "text!",
      "default_branch": "text! =main",
      "setup_script": "longtext",
      "remote_url": "text",
      "active": "bool =true"
    },
    "provider_account": {
      "name": "text!",
      "provider": "choice anthropic|openai|google|openai_compatible|cli_claude|cli_codex =anthropic",
      "model_id": "text!",
      "base_url": "text",
      "api_key_env": "text!",
      "priority": "int! =1",
      "status": "choice ready|rate_limited|disabled =ready",
      "cooldown_until": "datetime",
      "requests_used": "int =0",
      "tokens_used": "int =0"
    },
    "workspace": {
      "repository": "ref repository!",
      "name": "text!",
      "branch": "text! unique",
      "base_branch": "text! =main",
      "worktree_path": "text!",
      "status": "choice provisioning|ready|running|needs_review|merged|archived =ready",
      "files_changed": "int =0",
      "insertions": "int =0",
      "deletions": "int =0",
      "diff_summary": "longtext",
      "pr_url": "text",
      "created_at": "datetime!"
    },
    "session": {
      "workspace": "ref workspace!",
      "parent_session": "ref session",
      "title": "text!",
      "agent_role": "choice lead|coder|researcher|reviewer|cli_worker =lead",
      "permission_mode": "choice plan|ask|auto =ask",
      "provider_account": "ref provider_account",
      "model_override": "text",
      "race_group": "text",
      "status": "choice idle|running|awaiting_approval|completed|failed|stopped =idle",
      "turns_count": "int =0",
      "tokens_used": "int =0",
      "last_error": "longtext",
      "created_at": "datetime!",
      "updated_at": "datetime!"
    },
    "message": {
      "session": "ref session!",
      "role": "choice user|assistant|steer|tool|system =user",
      "content": "longtext!",
      "reasoning": "longtext",
      "tool_name": "text",
      "model_used": "text",
      "tokens": "int =0",
      "created_at": "datetime!"
    },
    "approval": {
      "session": "ref session!",
      "workspace": "ref workspace!",
      "tool_name": "text!",
      "command_preview": "longtext!",
      "risk_level": "choice low|medium|high =medium",
      "status": "choice pending|approved|denied|expired =pending",
      "decision_note": "text",
      "decided_by": "text",
      "created_at": "datetime!",
      "decided_at": "datetime"
    },
    "diff_comment": {
      "workspace": "ref workspace!",
      "session": "ref session",
      "file_path": "text!",
      "line_number": "int!",
      "body": "longtext!",
      "status": "choice open|sent_to_agent|resolved =open",
      "created_at": "datetime!"
    }
  },
  "roles": {
    "viewer": {
      "label": "Viewer",
      "read": true,
      "write": [],
      "commands": []
    },
    "operator": {
      "label": "Operator",
      "read": true,
      "write": ["workspace", "session", "message", "diff_comment"],
      "commands": [
        "createWorkspace",
        "launchRace",
        "refreshDiff",
        "commitWorkspace",
        "startSession",
        "sendPrompt",
        "steerSession",
        "switchModel",
        "spawnSubagent",
        "stopSession",
        "approveRequest",
        "denyRequest",
        "sendCommentToAgent"
      ]
    },
    "owner": {
      "label": "Owner",
      "read": true,
      "write": true,
      "commands": [
        "createWorkspace",
        "launchRace",
        "refreshDiff",
        "commitWorkspace",
        "archiveWorkspace",
        "startSession",
        "sendPrompt",
        "steerSession",
        "switchModel",
        "spawnSubagent",
        "stopSession",
        "approveRequest",
        "denyRequest",
        "sendCommentToAgent",
        "resetCooldown"
      ]
    }
  },
  "commands": [
    {
      "id": "createWorkspace",
      "on": "repository",
      "label": "New workspace",
      "when": "active = true",
      "set": {},
      "refuse": ["Repository is inactive", "Branch name already exists"]
    },
    {
      "id": "launchRace",
      "on": "repository",
      "label": "Launch race",
      "when": "active = true",
      "set": {},
      "refuse": ["Repository is inactive", "Need two ready provider accounts to race"]
    },
    {
      "id": "refreshDiff",
      "on": "workspace",
      "label": "Refresh diff",
      "when": "status != archived",
      "set": {},
      "refuse": ["Archived workspaces cannot refresh diffs"]
    },
    {
      "id": "commitWorkspace",
      "on": "workspace",
      "label": "Commit changes",
      "when": "status != archived",
      "set": { "status": "needs_review" },
      "refuse": ["No changed files to commit", "Workspace is archived"]
    },
    {
      "id": "archiveWorkspace",
      "on": "workspace",
      "label": "Archive workspace",
      "when": "status != archived",
      "set": { "status": "archived" },
      "refuse": ["Cannot archive a workspace with running or awaiting-approval sessions"]
    },
    {
      "id": "startSession",
      "on": "workspace",
      "label": "Start session",
      "when": "status != archived",
      "set": {},
      "refuse": ["Cannot start a session on an archived workspace"]
    },
    {
      "id": "sendPrompt",
      "on": "session",
      "label": "Send prompt",
      "when": "status != stopped",
      "set": {},
      "refuse": ["Session is awaiting approval", "Session is stopped"]
    },
    {
      "id": "steerSession",
      "on": "session",
      "label": "Steer agent",
      "when": "status != stopped",
      "set": {},
      "refuse": ["Cannot steer a completed or stopped session"]
    },
    {
      "id": "switchModel",
      "on": "session",
      "label": "Switch model",
      "when": "status != stopped",
      "set": {},
      "refuse": ["Selected provider account is disabled"]
    },
    {
      "id": "spawnSubagent",
      "on": "session",
      "label": "Spawn sub-agent",
      "when": "status != stopped",
      "set": {},
      "refuse": ["Cannot spawn sub-agent from a stopped session"]
    },
    {
      "id": "stopSession",
      "on": "session",
      "label": "Stop session",
      "when": "status != stopped",
      "set": { "status": "stopped" },
      "refuse": ["Session is already stopped or completed"]
    },
    {
      "id": "approveRequest",
      "on": "approval",
      "label": "Approve",
      "when": "status = pending",
      "set": { "status": "approved" },
      "refuse": ["Approval request is no longer pending"]
    },
    {
      "id": "denyRequest",
      "on": "approval",
      "label": "Deny",
      "when": "status = pending",
      "set": { "status": "denied" },
      "refuse": ["Approval request is no longer pending"]
    },
    {
      "id": "sendCommentToAgent",
      "on": "diff_comment",
      "label": "Send to agent",
      "when": "status = open",
      "set": { "status": "sent_to_agent" },
      "refuse": ["Comment is already resolved", "Workspace has no active session"]
    },
    {
      "id": "resetCooldown",
      "on": "provider_account",
      "label": "Reset cooldown",
      "when": "status = rate_limited",
      "set": { "status": "ready" },
      "refuse": ["Disabled accounts must be re-enabled before resetting cooldown"]
    }
  ]
}
```
