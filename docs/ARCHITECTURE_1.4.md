# Taksal on Mistri 1.4.0 — Architecture & Migration Blueprint

Grounded directly against [`rbaljinder/mistri@73c985b`](https://github.com/rbaljinder/mistri/commit/73c985b174c2862fb5fade16ada05d5886bc0d09) (`#185`: `@mistriwork/mistri`, `@mistriwork/acp`, `@mistriwork/agent-ui`).

## 1. Zero-Sign-In Local Control Plane (`app.ts`)

```ts
auth: {
  mode: 'local',
  defaultRole: 'owner',
  roles: {
    viewer: { label: 'Viewer', read: true },
    operator: { ... },
    owner: { ... },
  },
}
```

- Opens `/` directly into Taksal's full-bleed workbench (`home: 'workbench'`, `layout: 'bare'`) with **no login wall** and **no `auth.db`** on loopback (`127.0.0.1`).
- Keeps role grants and scoped `/api/apps/taksal/v1/$mcp` intact when later deployed to a shared remote host.

> [!NOTE]
> Taksal now runs on **Mistri 1.5.1** with multiplexed `page.useAgentStreams`, native multi-root `<FileTree>`, windowed sticky `<AgentThread>`, and first-class Markdown, Mermaid.js, and sandboxed HTML previews.

```mermaid
flowchart LR
  User["Operator Workbench"] --> Diff["Pierre 1.7.2 Diff & Editor"]
  User --> Chat["AgentThread + Sandbox Composer"]
  Chat --> Harness["Two-Phase prepare() -> handle()"]
  Harness --> ACP["@mistriwork/acp Git Worktrees"]
  Harness --> Pause{"Needs You Gate?"}
  Pause -->|Yes| Inbox["Durable SQLite Approval Queue"]
  Pause -->|No| Stream["Multiplexed SSE useAgentStreams"]
  Inbox -->|Approve| Stream
  Stream --> User
```

## 2. Schema v2 Additions (`db/schema.sql`)

Extend the existing 7 tables (`repository`, `provider_account`, `workspace`, `session`, `message`, `approval`, `diff_comment`) to power every `@mistriwork/agent-ui` surface natively:

- **`session` additions:**
  - `runtime_kind`: `native | acp_claude | acp_codex | acp_gemini | acp_custom` (default `native`)
  - `acp_session_id`: `TEXT` (durable ACP v1 session resume ID via `acp.loadSession`)
  - `checkpoint_json`: `TEXT` (serialized `AgentTurnCheckpoint` for `resumeAgentTurn`)
- **`plan_step`** (binds to `<PlanView>`):
  - `id`, `session_id`, `position`, `title`, `status` (`pending | in_progress | completed | failed`), `detail`, `updated_at`
- **`tool_call`** (binds to `<ToolCallInspector>`):
  - `id`, `session_id`, `call_id`, `tool_name`, `status` (`running | completed | failed`), `input_json`, `output_preview`, `duration_ms`, `created_at`
- **`terminal_log`** (binds to `<TerminalOutput>`):
  - `id`, `workspace_id`, `session_id`, `command`, `output` (ANSI preserved for `parseAnsiLine`), `exit_code`, `created_at`

## 3. Server Runtime Simplification (`server/` — ~1,400 Lines Replaced)

| Old 1.3.0 custom module | 1.4.0 Mistri replacement |
| --- | --- |
| `server/worktreeSandbox.ts` (387 LOC) | `createWorktreeSandbox`, `createWorkspaceSandbox` from `@mistriwork/acp` |
| `server/cliRunner.ts` (85 LOC) | `claudeCodeAcp`, `codexAcp`, `geminiAcp`, `customAcp`, `createAcpAgentRuntime`, `createCliAgentAdapter` from `@mistriwork/acp` |
| Custom `anthropicFetchModel` in `server/providers.ts` | `anthropicModel`, `openaiModel`, `geminiModel`, `openaiCompatibleModel`, `resolveAssistantModel`, `withModelFallback(..., { onFallback })` from `@mistriwork/mistri/agents` |
| Custom `beforeTool` approval collector & `executeApprovedToolCall` | `createPermissionBroker({ mode })` + `{ pause: true }` + `resumeAgentTurn` from `@mistriwork/mistri/agents` |
| Blocking turns inside DB transactions | Two-phase `prepare()` → transactional `handle()` + `createAgentStreamBridge` / `publishAgentEvent` SSE stream |
| Manual MCP glue | `createAppMcpBridgeConfig` + `mcpToolsToAgentTools(..., { authority: 'auto-from-annotations' })` |

### Dual-Engine Execution (Native + ACP)

Every `session` runs through one unified interface (`server/runtime.ts`, ~120 LOC):
- **`native`**: `runAgentTurn` / `resumeAgentTurn` on Mistri's harness with `withModelFallback` (whose `onFallback` marks cooling `provider_account`s automatically), `createWorktreeSandbox`, and `createPermissionBroker`.
- **`acp_claude` / `acp_codex` / `acp_gemini` / `acp_custom`**: `createAcpAgentRuntime` wrapping `claudeCodeAcp` / `codexAcp` / `geminiAcp` over stdio NDJSON, sharing the **exact same** `createPermissionBroker`, `createWorktreeSandbox`, and live Taksal `/$mcp` bridge!

## 4. Full-Bleed IDE Workbench (`pages/workbench.page.tsx` on `@mistriwork/agent-ui`)

Replaces ~950 lines of hand-rolled JSX with `@mistriwork/agent-ui` + `page.useAgentStream`:

- **Frame:** `<WorkbenchLayout>` (resizable panes with drag & keyboard arrows)
  - **`header`**: Taksal brand + repo/branch badge + `<TabStrip>` (`Thread` · `Race Compare` · `Plan` · `Files`) + `<ModeSwitcher>` (`plan | ask | auto`) + `<ModelPicker>` + `<CommandPalette>` (`⌘K`)
  - **`sidebar`**: `<SessionTree>` (`filterable`, hierarchical root → sub-agents, worktree branches, pending approval counters, `onFork`, `onCancel`)
  - **`main`**:
    - `Thread` tab: `<AgentThread>` (`mergeStreamingTurn` combining persisted `message` rows + live `page.useAgentStream`, `<CodeSurface>` for fenced code, inline `onApprove`/`onDeny`) + `<AgentComposer>` (slash commands `/plan`, `/race`, `/review`, `/steer`, `/spawn`, Cmd/Ctrl+Enter, Stop)
    - `Race Compare` tab: `<RaceCompare>` side-by-side comparison of parallel worktree/model race candidates with test checks & one-click pick winner
    - `Plan` tab: `<PlanView>` live structured plan steps & completion meter
    - `Files` tab: `<DefaultFileTree>` + `<CodeSurface>` worktree browser
  - **`inspector`**: `<DiffSurface>` / `<DiffView>` (`parseUnifiedDiff` + `streamStateToDiffFiles` + `onLineComment` → `sendCommentToAgent`) + `<ToolCallInspector>`
  - **`bottom`**: `<ApprovalQueue>` (cross-session Herder "Needs You" inbox merged via `streamStateToApprovals`) + `<TerminalOutput>` (ANSI-colored shell & test output)
  - **`statusBar`**: `<StatusBar>` (branch, `+ins/-del`, runtime `native | claude-acp | codex-acp | gemini-acp`, failover pool, token counter)

## 5. Verification Plan Once `1.4.0` Publishes

1. Update `package.json` to `@mistriwork/mistri@^1.4.0`, `@mistriwork/acp@^1.4.0`, `@mistriwork/agent-ui@^1.4.0`.
2. Delete obsolete glue (`server/worktreeSandbox.ts`, `server/cliRunner.ts`, custom Anthropic adapter).
3. Run `mistri migrate diff`, `mistri migrate up`, `node scripts/seed-domain.mjs`, `mistri check --app . --design --warnings --brief` (target: `ok`, 0 warnings).
4. Run `node --test 'tests/*.test.ts'` (including sandboxed `runAgentEval`, ACP worker smoke test, failover `onFallback`, and pause/resume round-trip).
5. Capture `mistri shot --app . /workbench --dark --light --both` and run `mistri grade`.
6. Create the clean initial commit on `main` and push to `rbaljinder/taksal`.
