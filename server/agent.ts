/**
 * Taksal Coding Agent & Dual-Engine Runtime built on Mistri 1.4.0
 * (`@mistriwork/mistri/agents`) + `@mistriwork/acp`.
 *
 * Highlights:
 * - Native Mistri 1.4.0 `{ pause }` in `beforeTool` -> serializable `AgentTurnCheckpoint`
 *   -> `resumeAgentTurn` for true mid-turn pause & resume ("Needs You" approvals).
 * - Live SSE streaming via `createAgentStreamBridge(String(sessionId))` -> `page.useAgentStream`.
 * - Shared `createPermissionBroker` across both native Mistri turns and live ACP v1 workers
 *   (`claudeCodeAcp`, `codexAcp`, `geminiAcp`, `customAcp`).
 * - Root-contained `@mistriwork/acp` `createWorkspaceSandbox` + `inspectWorktreeDiff`.
 * - Structured plan updates (`update_plan`) and terminal log capture for `@mistriwork/agent-ui`.
 */
import { accessSync, constants as fsConstants } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AcpBinaryNotFoundError,
  claudeCodeAcp,
  codexAcp,
  createAcpAgentRuntime,
  createCliAgentAdapter,
  geminiAcp,
  type AcpAgentRuntime,
} from '@mistriwork/acp';
import {
  createAgentStreamBridge,
  createDurableAgentWorkflow,
  createMemoryArtifactStore,
  createPermissionBroker,
  defineAgent,
  defineBlock,
  defineSkill,
  defineTool,
  resumeAgentTurn,
  runAgentTurn,
  type AgentDefinition,
  type AgentEvent,
  type AgentPrincipal,
  type AgentToolApprovalDecision,
  type AgentToolContext,
  type AgentTurnCheckpoint,
  type AgentTurnResult,
  type PermissionMode,
  type RunAgentOptions,
} from '@mistriwork/mistri/agents';
import {
  indexWorktreeSymbols,
  inspectWorktreeDiff,
  listWorktreeFiles,
  openWorktreeSandbox,
  searchWorktreeFiles,
} from './worktree.ts';
import { buildCompactRepoMap, discoverRepoRules, discoverRepoSkills } from './skills.ts';
import { buildMemoryPromptBlock } from './memory.ts';
import {
  discoverWorktreeDatabases,
  inspectWorktreeSqliteDb,
  queryWorktreeSqliteDb,
} from './worktreeDbExplorer.ts';
import {
  captureViewportMatrix,
  runVerificationContract,
  type ViewportCaptureResult,
  type ViewportName,
} from './verify.ts';
import { buildAcpSelfMcpConfig, callTaksalMcpTool, listTaksalMcpTools } from './selfMcp.ts';
import { recordAcpTurnToStore, replayAcpSessionHistory } from './acpSessionStore.ts';
import { callExternalMcpTool, loadExternalMcpConfigs } from './mcpClient.ts';
import { runRepoLifecycleHooks } from './hooks.ts';
import { resolveSymbolDefinition, searchCodebaseSemantic } from './codeIndex.ts';
import { computeSafeSymbolRenamePreview, detectInstalledLspServers } from './lspClient.ts';
import {
  appendLivingSpecContract,
  buildLivingSpecPromptBlock,
  toggleLivingSpecChecklistItem,
} from './livingSpec.ts';
import { consumePendingSteeringBlock } from './multiplayerSteering.ts';
import {
  acquireFileLease,
  checkFileLeaseConflict,
  listActiveFileLeases,
  postAgentMailboxMessage,
  readAgentMailbox,
  releaseFileLease,
  type MailboxMessageKind,
} from './agentMesh.ts';
import { getPtyScreenSnapshot, listPtyTabs } from './ptyManager.ts';
import {
  evaluateCommandPermission,
  evaluatePathPermission,
  loadRepoPermissionPolicy,
} from './permissions.ts';
import { buildWorktreeTools } from './agentTools.ts';
import {
  ACP_BINARY_BY_KIND,
  acpRuntimePool,
  buildAcpPromptWithHistory,
  closePooledAcpRuntime,
  createAcpRuntimeForKind,
  evictPooledEntry,
  getPooledAcpRuntimeCount,
  resolveAcpBinaryAvailability,
  touchPooledEntry,
  type PooledAcpEntry,
} from './agentAcpBridge.ts';
export {
  buildAcpPromptWithHistory,
  closePooledAcpRuntime,
  createAcpRuntimeForKind,
  getPooledAcpRuntimeCount,
  resolveAcpBinaryAvailability,
};

export type { AgentTurnCheckpoint, AgentTurnResult, PermissionMode, ViewportCaptureResult };
export type AgentRoleKind = 'lead' | 'coder' | 'researcher' | 'reviewer' | 'cli_worker';
export type RuntimeKind = 'native' | 'acp_claude' | 'acp_codex' | 'acp_gemini' | 'acp_custom';

export interface CapturedTerminalLog {
  readonly command: string;
  readonly output: string;
  readonly exitCode: number;
}

export interface CapturedPlanStep {
  readonly position: number;
  readonly title: string;
  readonly status: 'pending' | 'in_progress' | 'completed' | 'blocked' | 'skipped';
  readonly detail: string | null;
}

export interface CapturedToolCall {
  readonly callId: string;
  readonly toolName: string;
  readonly label: string | null;
  readonly status: 'running' | 'completed' | 'failed';
  readonly inputJson: string | null;
  readonly outputPreview: string | null;
  readonly durationMs: number;
}

export interface AttachedWorkspaceContext {
  readonly workspaceId: number;
  readonly repoSlug: string;
  readonly alias: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly worktreePath: string;
  readonly role: 'primary' | 'secondary';
}

export interface AvailableRepoSummary {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
  readonly defaultBranch: string;
}

export interface PinnedContextEntry {
  readonly kind: string;
  readonly ref: string;
  readonly title: string;
  readonly content: string;
}

export interface CodingAgentRunContext {
  readonly sessionId?: number | string;
  readonly workspaceName: string;
  readonly branch: string;
  readonly worktreePath: string;
  readonly agentRole: AgentRoleKind;
  readonly runtimeKind?: RuntimeKind;
  readonly permissionMode: PermissionMode;
  /** When true, bypasses Sandbox approval pauses for autonomous Full Access execution. */
  readonly fullAccess?: boolean;
  readonly modelId: string;
  readonly steeringNotes: readonly string[];
  readonly previewUrl?: string | null;
  readonly pinnedContext?: readonly PinnedContextEntry[];
  readonly disabledSkills?: readonly string[];
  readonly attachedWorkspaces?: AttachedWorkspaceContext[];
  readonly availableRepos?: readonly AvailableRepoSummary[];
  readonly onAttachRepository?: (
    repoSlug: string,
    branch?: string,
    reason?: string,
  ) => Promise<AttachedWorkspaceContext>;
  readonly terminalLogs?: CapturedTerminalLog[];
  readonly planSteps?: CapturedPlanStep[];
  readonly toolCalls?: CapturedToolCall[];
  readonly visualSnapshots?: ViewportCaptureResult[];
  /** Optional Mistri 1.6.0 per-turn USD spend cap (stops with `stopReason: 'budget_exceeded'`). */
  readonly maxCostUsd?: number;
  /** Optional Mistri 1.6.0 crash-recovery step checkpoint hook. */
  readonly onStepCheckpoint?: (checkpoint: AgentTurnCheckpoint) => Promise<void> | void;
  /** Wave 121.1: Force or disable native OS-sandboxed execution (`bwrap` / `sandbox-exec`) for `run_shell`. */
  readonly osSandboxShell?: boolean;
  /** Wave 121.1: Network mode when running `run_shell` inside native OS sandbox. */
  readonly osSandboxNetwork?: 'none' | 'host';
}

const MUTATING_TOOLS = new Set([
  'write_file',
  'edit_file',
  'run_shell',
  'acp_delegate',
  'attach_repository',
  'taksal_mcp_run',
  'external_mcp_call',
]);
const EXTERNAL_OR_DESTRUCTIVE_SHELL_PATTERN =
  /\b(rm\s+-rf|git\s+push\b|gh\s+pr\b|gh\s+release\b|npm\s+publish\b|git\s+reset\s+--hard|drop\s+table|sudo\b|mkfs\b)/i;
const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-ant-[a-zA-Z0-9_-]{12,}/g,
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
];

/** Redact accidental API keys or tokens before tool output re-enters model history. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, '[REDACTED_SECRET]');
  }
  return out;
}

export function assessRisk(toolName: string, input: Record<string, unknown>): 'low' | 'medium' | 'high' {
  if (toolName === 'run_shell') {
    const cmd = String(input.command ?? '');
    if (EXTERNAL_OR_DESTRUCTIVE_SHELL_PATTERN.test(cmd)) return 'high';
    return 'medium';
  }
  if (toolName === 'acp_delegate' || toolName === 'taksal_mcp_run') return 'high';
  if (toolName === 'write_file' || toolName === 'edit_file' || toolName === 'attach_repository') return 'medium';
  return 'low';
}

function summarizeToolCall(toolName: string, input: Record<string, unknown>): string {
  const repoPrefix = typeof input.repo === 'string' && input.repo.trim() ? `[${input.repo.trim()}] ` : '';
  if (toolName === 'run_shell' && typeof input.command === 'string') {
    return `${repoPrefix}Run shell command: ${input.command.slice(0, 120)}`;
  }
  if ((toolName === 'write_file' || toolName === 'edit_file') && typeof input.path === 'string') {
    return `${repoPrefix}${toolName === 'write_file' ? 'Write' : 'Edit'} file ${input.path}`;
  }
  if (toolName === 'attach_repository') {
    return `Attach repository "${String(input.repo_slug ?? input.repo ?? 'unknown')}" to this session`;
  }
  if (toolName === 'acp_delegate') {
    return `Delegate to ${String(input.runtime ?? 'acp')} worker`;
  }
  if (toolName === 'taksal_mcp_run') {
    return `Taksal Self-MCP command: ${String(input.tool ?? 'unknown')}`;
  }
  return `Execute ${toolName}`;
}

export function resolveRepoTarget(
  ctx: CodingAgentRunContext,
  repoHint: unknown,
): { readonly alias: string; readonly worktreePath: string; readonly isPrimary: boolean } {
  const raw = typeof repoHint === 'string' ? repoHint.trim() : '';
  const attached = ctx.attachedWorkspaces ?? [];
  if (!raw) {
    const primary = attached.find((w) => w.role === 'primary');
    return {
      alias: primary?.alias ?? ctx.workspaceName,
      worktreePath: primary?.worktreePath ?? ctx.worktreePath,
      isPrimary: true,
    };
  }
  const needle = raw.toLowerCase();
  const match = attached.find(
    (w) =>
      w.alias.toLowerCase() === needle ||
      w.repoSlug.toLowerCase() === needle ||
      w.repoSlug.toLowerCase().endsWith(`/${needle}`),
  );
  if (match) {
    return {
      alias: match.alias,
      worktreePath: match.worktreePath,
      isPrimary: match.worktreePath === ctx.worktreePath,
    };
  }
  const known = attached.map((w) => `${w.alias} (${w.repoSlug})`).join(', ') || ctx.workspaceName;
  throw new Error(
    `Repository "${raw}" is not attached to this session. Attached repos: ${known}. Call list_available_repos and attach_repository first.`,
  );
}


function buildSkillsAndBlocks(worktreePath: string, disabledSkills?: readonly string[]) {
  const diffSummaryBlock = defineBlock({
    name: 'diff_summary',
    description: 'Render a structured summary card of changed files and line deltas in the active worktree.',
    title: 'Worktree Diff Summary',
    async resolve() {
      const report = await inspectWorktreeDiff(worktreePath);
      return {
        branch: report.branch,
        filesChanged: report.filesChanged,
        insertions: report.insertions,
        deletions: report.deletions,
        files: report.files,
      };
    },
  });

  const disabled = new Set((disabledSkills ?? []).map((s) => s.toLowerCase()));
  const discovered = discoverRepoSkills(worktreePath).filter((s) => !disabled.has(s.id.toLowerCase()));
  const skills = discovered.map((entry) =>
    defineSkill({
      name: entry.name,
      description: entry.description,
      instructions: entry.instructions,
      blocks: entry.id === 'code-review' || entry.id === 'pr-prep' ? [diffSummaryBlock] : undefined,
    }),
  );

  return {
    skills,
    blocks: [diffSummaryBlock],
  };
}

// Run the same repository hooks and permission checks on operator-edited commands.
export async function checkCodingTool(ctx: CodingAgentRunContext, call: { name: string; input: Record<string, unknown> }) {
  // Wave 59: Run programmable PreToolUse lifecycle hooks from `.taksal/hooks.json` first.
  try {
    const hookOut = await runRepoLifecycleHooks(ctx.worktreePath, {
      event: 'PreToolUse',
      sessionId: ctx.sessionId,
      workspaceName: ctx.workspaceName,
      branch: ctx.branch,
      worktreePath: ctx.worktreePath,
      toolName: call.name,
      toolInput: call.input,
    });
    if (hookOut.decision === 'block') {
      return {
        allow: false as const,
        reason: hookOut.reason ?? `Blocked by PreToolUse hook "${hookOut.blockedBy ?? 'hook'}".`,
      };
    }
  } catch {
    // ignore hook runner errors so tool execution stays resilient
  }

  if (!MUTATING_TOOLS.has(call.name)) return undefined;

  if (ctx.permissionMode === 'plan') {
    return {
      allow: false as const,
      reason: `Plan mode is active (read-only). Tool "${call.name}" cannot modify files or execute commands until Plan mode is toggled off.`,
    };
  }

  // Wave 61: Enforce advisory hotspot file leases (.taksal/locks.json) before writes.
  if ((call.name === 'write_file' || call.name === 'edit_file') && ctx.sessionId != null) {
    const sid = Number(ctx.sessionId);
    const relPath = String(call.input.path ?? '');
    if (Number.isFinite(sid) && sid > 0 && relPath) {
      const leaseCheck = checkFileLeaseConflict(ctx.worktreePath, relPath, sid);
      if (leaseCheck.blocked && leaseCheck.holder) {
        return {
          allow: false as const,
          reason: `Hotspot file "${relPath}" is currently leased by ${leaseCheck.holder.agentLabel} (session #${leaseCheck.holder.sessionId} · ${leaseCheck.holder.branch}) until ${leaseCheck.holder.expiresAt}. Coordinate via send_agent_message or wait for release.`,
        };
      }
    }
  }

  // Enforce `.taksal/permissions.json` deny/ask/allow policy deterministically.
  const { policy } = loadRepoPermissionPolicy(ctx.worktreePath);
  let policyCommandDecision: 'allow' | 'ask' | 'deny' | 'default' = 'default';
  if (call.name === 'write_file' || call.name === 'edit_file') {
    const relPath = String(call.input.path ?? '');
    const pathCheck = evaluatePathPermission(policy, relPath);
    if (pathCheck.decision === 'deny') {
      return {
        allow: false as const,
        reason: `Protected path "${relPath}" is denied by .taksal/permissions.json (rule "${pathCheck.matchedRule ?? ''}").`,
      };
    }
  } else if (call.name === 'run_shell') {
    const cmd = String(call.input.command ?? '');
    const cmdCheck = evaluateCommandPermission(policy, cmd);
    policyCommandDecision = cmdCheck.decision;
    if (cmdCheck.decision === 'deny') {
      return {
        allow: false as const,
        reason: `Command denied by .taksal/permissions.json (rule "${cmdCheck.matchedRule ?? ''}").`,
      };
    }
  }

  // Full Access explicitly bypasses Sandbox approval pauses (after deny rules & PreToolUse hooks).
  if (ctx.fullAccess) {
    return undefined;
  }
  if (policyCommandDecision === 'allow') {
    return undefined;
  }

  const risk = assessRisk(call.name, call.input);
  const isExternalOrScopeChange = risk === 'high' || call.name === 'attach_repository';
  const needsGate =
    policyCommandDecision === 'ask' ||
    ctx.permissionMode === 'ask' ||
    (ctx.permissionMode === 'auto' && isExternalOrScopeChange);

  if (needsGate) {
    return {
      pause: {
        risk,
        summary: summarizeToolCall(call.name, call.input),
        payload: { tool: call.name, input: call.input },
      },
    };
  }

  return undefined;
}

/**
 * Construct the authority-aware Mistri 1.5.1 `AgentDefinition` for a Taksal session.
 * Uses Mistri's native `beforeTool` `{ pause }` gate so approval-gated turns
 * produce a serializable `AgentTurnCheckpoint` resumable via `resumeAgentTurn`.
 */
export function buildCodingAgent(ctx: CodingAgentRunContext): AgentDefinition {
  const tools = buildWorktreeTools(ctx);
  const { skills, blocks } = buildSkillsAndBlocks(ctx.worktreePath, ctx.disabledSkills);

  const researcherSubagent = defineAgent({
    id: 'researcher',
    description: 'Read-only codebase explorer that maps files, symbols, and architecture without mutating the worktree.',
    model: ctx.modelId,
    instructions:
      'You are a Taksal researcher sub-agent. Explore files and diffs read-only and return a concise technical brief with exact file paths.',
    tools: tools.readOnly,
    limits: { maxSteps: 4, maxOutputTokens: 2048 },
  });

  const reviewerSubagent = defineAgent({
    id: 'reviewer',
    description: 'Read-only diff reviewer that inspects changes for regressions, security flaws, and test gaps.',
    model: ctx.modelId,
    instructions:
      'You are a Taksal reviewer sub-agent. Inspect git_diff and changed files, and list concrete findings by file and line.',
    tools: tools.readOnly,
    skills: skills.length > 0 ? [skills[0]!] : [],
    limits: { maxSteps: 4, maxOutputTokens: 2048 },
  });

  const coderSubagent = defineAgent({
    id: 'coder',
    description: 'Focused implementer sub-agent that applies scoped edits in the worktree.',
    model: ctx.modelId,
    instructions:
      'You are a Taksal coder sub-agent. Implement the delegated change cleanly inside the isolated worktree and report modified files.',
    tools: tools.all,
    limits: { maxSteps: 6, maxOutputTokens: 4096 },
  });

  const isReadOnlyRole = ctx.agentRole === 'researcher' || ctx.agentRole === 'reviewer';
  const activeTools = isReadOnlyRole ? tools.readOnly : tools.all;
  const subagents = ctx.agentRole === 'lead' ? [researcherSubagent, reviewerSubagent, coderSubagent] : [];

  return defineAgent({
    id: `taksal-${ctx.agentRole}`,
    description: `Taksal ${ctx.agentRole} coding agent operating in isolated worktree ${ctx.branch}.`,
    model: ctx.modelId,
    instructions: [
      `You are Taksal (${ctx.agentRole}), a coding agent operating in isolated Git worktree "${ctx.workspaceName}" on branch "${ctx.branch}".`,
      `Active permission mode: ${ctx.permissionMode}.`,
      'Inspect real files before proposing edits. Keep diffs minimal, idiomatic, and verified.',
      'Write concise, high-signal responses focused on what the developer cares about: lead with the outcome, summarize concrete file/behavior changes in short bullets, note verification status, and call out any decision or approval needed. Avoid narrating internal tool calls or permission plumbing.',
    ].join('\n'),
    tools: activeTools,
    skills,
    blocks,
    subagents,
    limits: { maxSteps: 8, maxOutputTokens: 4096 },
    hooks: {
      async beforeTurn() {
        const extra: string[] = [
          `Workspace: ${ctx.workspaceName} (branch: ${ctx.branch}, mode: ${ctx.permissionMode}).`,
          'Self-MCP Control Plane: You can inspect Taksal state with `taksal_mcp_list` and `taksal_mcp_read`, or orchestrate Taksal itself (spawn sub-agents, launch races, sync GitHub PRs, run routines, start sessions from Jira/Slack) with `taksal_mcp_run` (approval-gated; self-approval is forbidden).',
        ];
        const extMcps = loadExternalMcpConfigs(ctx.worktreePath);
        if (extMcps.length > 0) {
          extra.push(
            `External MCP servers configured in worktree (.mcp.json): ${extMcps.map((m) => `${m.name} (${m.transport})`).join(', ')} — invoke tools via \`external_mcp_call\` (approval-gated).`,
          );
        }
        if (ctx.previewUrl) {
          extra.push(
            `Active session preview server: ${ctx.previewUrl} — call \`capture_preview\` to verify desktop/tablet/mobile rendering and zero console errors.`,
          );
        }
        const repoMap = buildCompactRepoMap(ctx.worktreePath, { maxFiles: 36, maxChars: 4800 });
        if (repoMap.text) {
          extra.push(repoMap.text);
        }
        const repoRules = discoverRepoRules(ctx.worktreePath);
        if (repoRules.length > 0) {
          extra.push(
            'Repository rules (auto-discovered from worktree):',
            ...repoRules.map((r) => `--- [RULES: ${r.path}] ---\n${r.content.slice(0, 3500)}`),
          );
        }
        const projectMemory = buildMemoryPromptBlock(ctx.worktreePath, { maxChars: 2400, maxEntries: 16 });
        if (projectMemory.text) {
          extra.push(projectMemory.text);
        }
        const livingSpecBlock = buildLivingSpecPromptBlock(ctx.worktreePath);
        if (livingSpecBlock) {
          extra.push(livingSpecBlock);
        }
        const steeringBlock = consumePendingSteeringBlock(ctx.worktreePath, Number(ctx.sessionId ?? 0));
        if (steeringBlock) {
          extra.push(steeringBlock);
        }
        if (ctx.pinnedContext && ctx.pinnedContext.length > 0) {
          extra.push(
            'Pinned session context (live-synced from worktree & operator notes):',
            ...ctx.pinnedContext.map(
              (c) => `--- [${c.kind.toUpperCase()}] ${c.title} (${c.ref}) ---\n${c.content.slice(0, 6000)}`,
            ),
          );
        }
        if (ctx.attachedWorkspaces && ctx.attachedWorkspaces.length > 0) {
          extra.push(
            'Attached repositories in this session (pass `repo: "<alias>"` to file/search/diff/shell tools to target a non-primary repo):',
            ...ctx.attachedWorkspaces.map(
              (w) => `- ${w.alias} [${w.role}] (${w.repoSlug}) — branch "${w.branch}" (base "${w.baseBranch}")`,
            ),
          );
        }
        if (ctx.availableRepos && ctx.availableRepos.length > 1) {
          extra.push(
            'If this task requires reading or editing another registered repository, call `list_available_repos` and `attach_repository` to expand the session cleanly.',
          );
        }
        if (ctx.steeringNotes.length > 0) {
          extra.push(
            'Operator steering directives (follow these strictly):',
            ...ctx.steeringNotes.map((note, idx) => `${idx + 1}. ${note}`),
          );
        }
        try {
          const sid = Number(ctx.sessionId ?? 0) || undefined;
          const unreadPeer = readAgentMailbox(ctx.worktreePath, {
            sessionId: sid,
            unreadOnly: true,
            limit: 6,
          });
          if (unreadPeer.length > 0) {
            extra.push(
              'Peer Agent Mesh Mailbox messages (coordinate with peers via `send_agent_message`):',
              ...unreadPeer.map(
                (m) => `- [${m.kind}] from ${m.fromLabel}: "${m.subject}" — ${m.body.slice(0, 260)}`,
              ),
            );
          }
          const activeLeases = listActiveFileLeases(ctx.worktreePath).filter(
            (l) => sid == null || l.sessionId !== sid,
          );
          if (activeLeases.length > 0) {
            extra.push(
              'Active hotspot file leases held by other sessions (do NOT edit these until released; coordinate via `send_agent_message`):',
              ...activeLeases.map(
                (l) => `- ${l.filePath} (held by ${l.agentLabel} on ${l.branch} until ${l.expiresAt})`,
              ),
            );
          }
        } catch {
          // non-fatal mesh read
        }
        try {
          const startHooks = await runRepoLifecycleHooks(ctx.worktreePath, {
            event: 'SessionStart',
            sessionId: ctx.sessionId,
            workspaceName: ctx.workspaceName,
            branch: ctx.branch,
            worktreePath: ctx.worktreePath,
          });
          if (startHooks.additionalContext.length > 0) {
            extra.push(
              'Lifecycle hook context (SessionStart):',
              ...startHooks.additionalContext,
            );
          }
        } catch {
          // non-fatal SessionStart hook failure
        }
        return { extraSystem: extra.join('\n') };
      },
      beforeTool: call => checkCodingTool(ctx, call),
      async afterTool(call: { name: string; input?: Record<string, unknown> }, outcome: { result: string }) {
        let nextResult = redactSecrets(outcome.result);
        try {
          const hookOut = await runRepoLifecycleHooks(ctx.worktreePath, {
            event: 'PostToolUse',
            sessionId: ctx.sessionId,
            workspaceName: ctx.workspaceName,
            branch: ctx.branch,
            worktreePath: ctx.worktreePath,
            toolName: call.name,
            toolInput: call.input,
            toolOutput: nextResult.slice(0, 4000),
          });
          if (hookOut.decision === 'block' && hookOut.reason) {
            nextResult = `${nextResult}\n\n[PostToolUse Hook Warning: ${hookOut.reason}]`;
          } else if (hookOut.additionalContext.length > 0) {
            nextResult = `${nextResult}\n\n${hookOut.additionalContext.join('\n')}`;
          }
        } catch {
          // non-fatal PostToolUse hook failure
        }
        if (nextResult !== outcome.result) {
          return { result: nextResult };
        }
        return undefined;
      },
    },
  });
}

function createEventCollector(
  ctx: CodingAgentRunContext,
  externalEmit?: (event: AgentEvent) => void,
): { emit: (event: AgentEvent) => void; close: () => void } {
  const bridge = ctx.sessionId != null ? createAgentStreamBridge(String(ctx.sessionId)) : null;
  const startedAt = new Map<string, number>();

  const emit = (event: AgentEvent) => {
    bridge?.onEvent(event);
    externalEmit?.(event);

    if (ctx.planSteps && event.event === 'plan' && Array.isArray(event.data.steps)) {
      ctx.planSteps.length = 0;
      for (const raw of event.data.steps) {
        if (!raw || typeof raw !== 'object') continue;
        const step = raw as Record<string, unknown>;
        const title = String(step.title ?? step.content ?? '').trim();
        if (!title) continue;
        const st = String(step.status ?? 'pending');
        ctx.planSteps.push({
          position: ctx.planSteps.length + 1,
          title,
          status:
            st === 'completed' || st === 'in_progress' || st === 'blocked'
              ? st
              : 'pending',
          detail: typeof step.detail === 'string' ? step.detail : null,
        });
      }
    }

    if (ctx.toolCalls) {
      if (event.event === 'tool_call' || event.event === 'running') {
        const callId = String(event.data.id ?? `call_${ctx.toolCalls.length + 1}`);
        startedAt.set(callId, Date.now());
      } else if (event.event === 'step' || event.event === 'tool_call_update') {
        const d = event.data;
        const callId = String(d.id ?? `call_${ctx.toolCalls.length + 1}`);
        const t0 = startedAt.get(callId) ?? Date.now();
        const statusRaw = String(d.status ?? (d.failed ? 'failed' : 'completed'));
        if (event.event === 'tool_call_update' && statusRaw === 'running') return;
        ctx.toolCalls.push({
          callId,
          toolName: String(d.tool ?? d.name ?? 'tool'),
          label: typeof d.label === 'string' ? d.label : null,
          status: statusRaw === 'failed' || d.failed === true ? 'failed' : 'completed',
          inputJson: d.input ? JSON.stringify(d.input) : null,
          outputPreview: typeof d.output === 'string' ? redactSecrets(d.output).slice(0, 1200) : null,
          durationMs: Math.max(1, Date.now() - t0),
        });
      }
    }
  };

  return {
    emit,
    close: () => {
      // Keep stream open briefly so active SSE clients flush final events; bridge persists replay buffer.
      void bridge;
    },
  };
}


interface ActiveTurnHandle {
  readonly controller: AbortController;
  readonly startedAt: number;
  runtime?: AcpAgentRuntime;
}

const activeTurnControllers = new Map<string, ActiveTurnHandle>();

/** Cancel an in-flight native or ACP coding turn immediately via AbortController + runtime.cancel(). */
export async function cancelActiveTurn(sessionId: string | number): Promise<{
  readonly cancelled: boolean;
  readonly message: string;
}> {
  const key = String(sessionId);
  const handle = activeTurnControllers.get(key);
  if (!handle) {
    return { cancelled: false, message: 'No active turn in flight for this session.' };
  }
  handle.controller.abort(new Error('Cancelled by operator'));
  if (handle.runtime?.cancel) {
    await Promise.resolve(handle.runtime.cancel()).catch(() => undefined);
  }
  activeTurnControllers.delete(key);
  return { cancelled: true, message: `Cancelled active turn for session #${key}.` };
}

/** Check whether a session currently has an in-flight turn registered. */
export function hasActiveTurn(sessionId: string | number): boolean {
  return activeTurnControllers.has(String(sessionId));
}

export class AgentRuntimeUnavailable extends Error {}

/**
 * Execute one coding-agent turn via Mistri 1.6.0 `runAgentTurn` (or bundled/global ACP v1
 * runtime when `runtimeKind !== 'native'`), reusing live ACP sessions per `(sessionId, runtimeKind, worktreePath)`
 * for instant multi-turn memory, live abort support, and streaming `AgentEvent`s to `createAgentStreamBridge`.
 */
export async function executeCodingTurn(options: {
  readonly runtimeFactory?: typeof createAcpRuntimeForKind;
  readonly context: CodingAgentRunContext;
  readonly prompt: string;
  readonly model: RunAgentOptions['model'];
  readonly principal: AgentPrincipal;
  readonly history?: RunAgentOptions['history'];
  readonly emit?: (event: AgentEvent) => void;
}): Promise<AgentTurnResult> {
  const sandbox = openWorktreeSandbox(options.context.worktreePath);
  const collector = createEventCollector(options.context, options.emit);
  const permissions = createPermissionBroker({
    mode: options.context.permissionMode,
    confirmDestructiveInAuto: true,
  });

  const sessionKey = String(options.context.sessionId ?? 'anon');
  const controller = new AbortController();
  const turnHandle: ActiveTurnHandle = { controller, startedAt: Date.now() };
  activeTurnControllers.set(sessionKey, turnHandle);

  try {
    if (options.context.runtimeKind && options.context.runtimeKind !== 'native') {
      const spec = ACP_BINARY_BY_KIND[options.context.runtimeKind];
      const check = resolveAcpBinaryAvailability(options.context.runtimeKind);
      if (options.runtimeFactory || check.available) {
        const poolKey = `${sessionKey}:${options.context.runtimeKind}:${options.context.worktreePath}`;
        const existing = acpRuntimePool.get(poolKey);
        const isColdStart = !existing;
        const entry: PooledAcpEntry =
          existing ??
          (() => {
            const runtime = (options.runtimeFactory ?? createAcpRuntimeForKind)(options.context.runtimeKind, options.context.worktreePath, {
              sessionId: options.context.sessionId,
            });
            const created: PooledAcpEntry = {
              key: poolKey,
              sessionId: sessionKey,
              runtime,
              turnsCompleted: 0,
              idleTimer: null,
            };
            acpRuntimePool.set(poolKey, created);
            return created;
          })();
        touchPooledEntry(entry);
        turnHandle.runtime = entry.runtime;

        let effectiveHistory = options.history;
        if (isColdStart && (!effectiveHistory || effectiveHistory.length === 0) && options.context.sessionId != null) {
          try {
            const replayed = await replayAcpSessionHistory(options.context.sessionId);
            if (replayed.history.length > 0) {
              effectiveHistory = replayed.history as RunAgentOptions['history'];
            }
          } catch {
            // Non-fatal: continue with direct prompt if SQLite store is unavailable
          }
        }

        const effectivePrompt =
          isColdStart && effectiveHistory && effectiveHistory.length > 0
            ? buildAcpPromptWithHistory(options.prompt, effectiveHistory)
            : options.prompt;

        try {
          const acpResult = await entry.runtime.prompt(effectivePrompt, {
            principal: options.principal,
            cwd: options.context.worktreePath,
            permissions,
            sandbox,
            signal: controller.signal,
            emit: collector.emit,
          });
          entry.turnsCompleted += 1;
          touchPooledEntry(entry);
          if (options.context.sessionId != null) {
            void recordAcpTurnToStore({
              sessionId: options.context.sessionId,
              title: options.context.workspaceName || `Session #${options.context.sessionId}`,
              agentId: options.context.runtimeKind,
              model: options.context.modelId,
              cwd: options.context.worktreePath,
              branch: options.context.branch,
              prompt: options.prompt,
              assistantText: typeof acpResult.text === 'string' ? acpResult.text : '',
              inputTokens: acpResult.usage?.input,
              outputTokens: acpResult.usage?.output,
              status: 'active',
            }).catch(() => undefined);
          }
          return acpResult;
        } catch (err) {
          await evictPooledEntry(poolKey);
          if (controller.signal.aborted) {
            return {
              agentId: options.context.runtimeKind,
              text: 'Turn cancelled by operator.',
              reasoning: [],
              steps: [],
              blocks: [],
              artifacts: [],
              usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              totalTokens: 0,
              modelSteps: 0,
              stopReason: 'cancelled',
            } as unknown as AgentTurnResult;
          }
          // The agent may already have acted. Replaying through another provider can repeat edits.
          if (err instanceof AcpBinaryNotFoundError) {
            throw new AgentRuntimeUnavailable(`${spec.label} is unavailable. ${spec.installHint}`);
          }
          const message = err instanceof Error ? err.message : String(err);
          if (/auth|api key|login|sign in|unauthorized|401|not configured/i.test(message)) {
            throw new AgentRuntimeUnavailable(`${spec.label} needs sign-in. ${spec.loginHint}`);
          }
          throw new AgentRuntimeUnavailable(`${spec.label} disconnected. Check the workspace before retrying.`);
        }
      }
      throw new AgentRuntimeUnavailable(`${spec.label} is unavailable. ${check.installHint}`);
    }

    const agent = buildCodingAgent(options.context);
    const artifacts = createMemoryArtifactStore();

    try {
      const nativeTurn = await runAgentTurn(agent, options.prompt, {
        model: options.model,
        principal: options.principal,
        history: options.history,
        sandbox,
        artifacts,
        permissions,
        signal: controller.signal,
        effort: 'medium',
        emit: collector.emit,
        ...(options.context.maxCostUsd && options.context.maxCostUsd > 0
          ? { budget: { maxCostUsd: options.context.maxCostUsd } }
          : {}),
        ...(options.context.onStepCheckpoint
          ? { onStepCheckpoint: options.context.onStepCheckpoint }
          : {}),
      });
      if ('stopReason' in nativeTurn && nativeTurn.stopReason === 'budget_exceeded') {
        const cap = options.context.maxCostUsd ? `$${options.context.maxCostUsd.toFixed(2)}` : 'configured USD cap';
        return {
          ...nativeTurn,
          text: `${nativeTurn.text ? `${nativeTurn.text}\n\n` : ''}Turn paused: reached the session spend ceiling (${cap}). Increase the session budget in Context & Budget to continue.`,
        };
      }
      let stopHookNote = '';
      if (!('paused' in nativeTurn && nativeTurn.paused)) {
        try {
          const stopEvent = options.context.agentRole === 'lead' ? 'Stop' : 'SubagentStop';
          const stopOut = await runRepoLifecycleHooks(options.context.worktreePath, {
            event: stopEvent,
            sessionId: options.context.sessionId,
            workspaceName: options.context.workspaceName,
            branch: options.context.branch,
            worktreePath: options.context.worktreePath,
            stopReason: 'stopReason' in nativeTurn ? String(nativeTurn.stopReason ?? 'completed') : 'completed',
          });
          if (stopOut.decision === 'block' && stopOut.reason) {
            stopHookNote = `\n\n> **Lifecycle Hook (${stopEvent} Gate):** ${stopOut.reason}`;
          } else if (stopOut.additionalContext.length > 0) {
            stopHookNote = `\n\n> **Lifecycle Hook (${stopEvent}):** ${stopOut.additionalContext.join(' · ')}`;
          }
        } catch {
          // non-fatal Stop hook failure
        }
      }
      if (stopHookNote && 'text' in nativeTurn && typeof nativeTurn.text === 'string') {
        return {
          ...nativeTurn,
          text: `${nativeTurn.text}${stopHookNote}`,
        };
      }
      return nativeTurn;
    } catch (err) {
      if (controller.signal.aborted) {
        return {
          agentId: 'taksal-lead',
          text: 'Turn cancelled by operator.',
          reasoning: [],
          steps: [],
          blocks: [],
          artifacts: [],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          totalTokens: 0,
          modelSteps: 0,
          stopReason: 'cancelled',
        } as unknown as AgentTurnResult;
      }
      throw err;
    }
  } finally {
    if (activeTurnControllers.get(sessionKey) === turnHandle) {
      activeTurnControllers.delete(sessionKey);
    }
  }
}

/**
 * Resume a paused coding-agent turn using Mistri 1.4.0's native `resumeAgentTurn`.
 */
export async function resumeCodingTurn(options: {
  readonly context: CodingAgentRunContext;
  readonly checkpoint: AgentTurnCheckpoint;
  readonly decisions: Readonly<Record<string, AgentToolApprovalDecision>>;
  readonly model: RunAgentOptions['model'];
  readonly principal: AgentPrincipal;
  readonly emit?: (event: AgentEvent) => void;
}): Promise<AgentTurnResult> {
  const agent = buildCodingAgent(options.context);
  const sandbox = openWorktreeSandbox(options.context.worktreePath);
  const artifacts = createMemoryArtifactStore();
  const collector = createEventCollector(options.context, options.emit);

  return resumeAgentTurn(agent, options.checkpoint, options.decisions, {
    model: options.model,
    principal: options.principal,
    sandbox,
    artifacts,
    effort: 'medium',
    emit: collector.emit,
  });
}

/**
 * Create a durable workflow wrapper for long-running coding sessions via
 * `@mistriwork/mistri/agents`'s `createDurableAgentWorkflow`.
 */
export function createDurableCodingWorkflow(
  context: CodingAgentRunContext,
  options: Omit<RunAgentOptions, 'history' | 'signal' | 'sandbox'>,
) {
  const agent = buildCodingAgent(context);
  return createDurableAgentWorkflow(agent, {
    ...options,
    sandbox: openWorktreeSandbox(context.worktreePath),
  });
}

/**
 * Fallback direct executor for seeded/legacy approval rows that do not carry a
 * serialized `AgentTurnCheckpoint` from `runAgentTurn`.
 */
export async function executeStandaloneApprovedTool(
  worktreePath: string,
  commandPreview: string,
): Promise<{ readonly ok: boolean; readonly summary: string; readonly terminal?: CapturedTerminalLog }> {
  let parsed: { tool?: string; input?: Record<string, unknown> } | null = null;
  try {
    parsed = JSON.parse(commandPreview) as { tool?: string; input?: Record<string, unknown> };
  } catch {
    return { ok: true, summary: `Approved action: ${commandPreview.slice(0, 140)}` };
  }

  const sandbox = openWorktreeSandbox(worktreePath);
  const tool = parsed?.tool;
  const input = parsed?.input ?? {};

  if (tool === 'write_file' && typeof input.path === 'string' && typeof input.content === 'string') {
    await sandbox.writeFile(input.path, input.content);
    return { ok: true, summary: `Executed approved write_file on ${input.path} (${input.content.length} bytes).` };
  }

  if (
    tool === 'edit_file' &&
    typeof input.path === 'string' &&
    typeof input.old_text === 'string' &&
    typeof input.new_text === 'string'
  ) {
    const current = await sandbox.readFile(input.path);
    const updated = current.replace(input.old_text, input.new_text);
    await sandbox.writeFile(input.path, updated);
    return { ok: true, summary: `Executed approved edit_file on ${input.path}.` };
  }

  if (tool === 'run_shell' && typeof input.command === 'string') {
    const res = await sandbox.exec(input.command, { timeoutMs: 25_000 });
    const out = redactSecrets([res.stdout, res.stderr].filter(Boolean).join('\n').trim() || '(no output)');
    return {
      ok: res.exitCode === 0,
      summary: `Executed approved shell "${input.command}" (exit ${res.exitCode}): ${out.slice(0, 220)}`,
      terminal: { command: input.command, output: out.slice(0, 8000), exitCode: res.exitCode },
    };
  }

  if (tool === 'taksal_mcp_run' && typeof input.tool === 'string') {
    const args =
      input.args && typeof input.args === 'object' && !Array.isArray(input.args)
        ? (input.args as Record<string, unknown>)
        : {};
    const res = await callTaksalMcpTool({
      tool: input.tool,
      args,
      requireReadOnly: false,
    });
    return {
      ok: res.ok,
      summary: `Executed approved Self-MCP ${res.tool}: ${res.output.slice(0, 220)}`,
    };
  }

  return { ok: true, summary: `Approved ${tool ?? 'action'} completed.` };
}

const GENERIC_TITLE_RE =
  /^(?:new\s+session|untitled(?:\s+session)?|fresh\s+session|coding\s+session|quick\s+session|session\s*#?\d*|chat(?:\s+session)?)$/i;

/** Returns true when a session still carries a generic placeholder title suitable for first-prompt auto-titling. */
export function isGenericSessionTitle(title: string | null | undefined): boolean {
  const trimmed = (title ?? '').trim();
  if (!trimmed || trimmed.length <= 3) return true;
  return GENERIC_TITLE_RE.test(trimmed);
}

/**
 * Distills a concise 4–7 word Title-Case session title from the operator's first prompt.
 * Strips slash prefixes, code fences, leading filler phrases, and excessive punctuation.
 */
export function deriveSmartSessionTitle(prompt: string): string {
  const cleaned = prompt
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\/[a-z_-]+\s*/i, '')
    .replace(/\[(?:STEER|FIX|REVIEW)[^\]]*\]\s*/gi, '')
    .replace(/^(?:(?:please|can you|could you|help me|let'?s|i want to|i need to|we should)\s+)+/i, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'Coding Session';
  const words = cleaned
    .split(/\s+/)
    .map((w) => w.replace(/^[,.;:!?()[\]"']+|[,.;:!?()[\]"']+$/g, ''))
    .filter(Boolean)
    .slice(0, 7);

  if (words.length === 0) return 'Coding Session';
  const raw = words.join(' ');
  const titled = raw.charAt(0).toUpperCase() + raw.slice(1);
  return titled.length > 56 ? `${titled.slice(0, 53).trimEnd()}…` : titled;
}
