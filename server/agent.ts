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

function buildWorktreeTools(ctx: CodingAgentRunContext) {
  const worktreePath = ctx.worktreePath;

  const getSandbox = (repoHint: unknown, fallbackSandbox?: AgentToolContext['sandbox']) => {
    const target = resolveRepoTarget(ctx, repoHint);
    if (target.isPrimary && fallbackSandbox) {
      return { target, sandbox: fallbackSandbox };
    }
    return { target, sandbox: openWorktreeSandbox(target.worktreePath) };
  };

  const listFilesTool = defineTool({
    name: 'list_files',
    description: 'List files inside the isolated Git worktree (pass optional `repo` alias/slug in multi-repo sessions).',
    authority: 'readOnly',
    input: {
      repo: { type: 'string', description: 'Optional attached repository alias or slug (defaults to primary)' },
      limit: { type: 'number', description: 'Max files to list (default 80)' },
    },
    async run(input: Record<string, unknown>) {
      const target = resolveRepoTarget(ctx, input.repo);
      const limit = typeof input.limit === 'number' ? Math.min(200, Math.max(1, input.limit)) : 80;
      const files = await listWorktreeFiles(target.worktreePath, limit);
      return {
        label: `Listed ${files.length} files in ${target.alias}`,
        summary: { repo: target.alias, count: files.length, files },
      };
    },
  });

  const readFileTool = defineTool({
    name: 'read_file',
    description: 'Read a UTF-8 file from an attached Git worktree (pass optional `repo` alias/slug in multi-repo sessions).',
    authority: 'readOnly',
    input: {
      path: { type: 'string', required: true, description: 'Relative path inside the worktree' },
      repo: { type: 'string', description: 'Optional attached repository alias or slug' },
    },
    async run(input: Record<string, unknown>, toolCtx: AgentToolContext) {
      const path = String(input.path);
      const { target, sandbox } = getSandbox(input.repo, toolCtx.sandbox);
      const content = await sandbox.readFile(path);
      return {
        label: `Read ${target.isPrimary ? path : `${target.alias}:${path}`}`,
        summary: { repo: target.alias, path, lines: content.split('\n').length, content },
      };
    },
  });

  const searchCodeTool = defineTool({
    name: 'search_code',
    description:
      'Fast ripgrep-powered code search across an attached worktree (or all attached repos when `repo` is "*"). Supports regex and file globs.',
    authority: 'readOnly',
    input: {
      query: { type: 'string', required: true, description: 'Text or regex pattern to search for' },
      repo: { type: 'string', description: 'Optional repo alias/slug, or "*" to search all attached repos' },
      regex: { type: 'boolean', description: 'Treat query as regular expression (default false)' },
      glob: { type: 'string', description: 'Optional comma-separated glob filter (e.g. "*.ts,!*.test.ts")' },
    },
    async run(input: Record<string, unknown>) {
      const query = String(input.query ?? '').trim();
      const targets =
        input.repo === '*' && ctx.attachedWorkspaces && ctx.attachedWorkspaces.length > 0
          ? ctx.attachedWorkspaces.map((w) => ({
              alias: w.alias,
              worktreePath: w.worktreePath,
            }))
          : [resolveRepoTarget(ctx, input.repo)];

      const matches: Array<{ repo: string; path: string; line: number; text: string }> = [];
      let engine = 'node';
      for (const target of targets) {
        if (matches.length >= 40) break;
        const rep = await searchWorktreeFiles(target.worktreePath, query, {
          maxHits: 40 - matches.length,
          regex: Boolean(input.regex),
          glob: typeof input.glob === 'string' ? input.glob : undefined,
        });
        if (rep.engine === 'ripgrep') engine = 'ripgrep';
        for (const h of rep.hits) {
          matches.push({ repo: target.alias, path: h.path, line: h.line, text: h.preview });
        }
      }
      return {
        label: `Found ${matches.length} match(es) via ${engine} for "${query}"`,
        summary: { query, engine, matches },
      };
    },
  });

  const searchSymbolsTool = defineTool({
    name: 'search_symbols',
    description:
      'Locate exported functions, classes, interfaces, types, Mistri commands, and SQL tables across an attached worktree.',
    authority: 'readOnly',
    input: {
      query: { type: 'string', description: 'Optional symbol name or file filter' },
      repo: { type: 'string', description: 'Optional attached repository alias or slug' },
    },
    async run(input: Record<string, unknown>) {
      const target = resolveRepoTarget(ctx, input.repo);
      const q = typeof input.query === 'string' ? input.query : '';
      const symbols = await indexWorktreeSymbols(target.worktreePath, q, 50);
      return {
        label: `Indexed ${symbols.length} symbol(s) in ${target.alias}`,
        summary: { repo: target.alias, count: symbols.length, symbols },
      };
    },
  });

  const gitDiffTool = defineTool({
    name: 'git_diff',
    description: 'Inspect live Git status, changed file counts, and unified diff for an attached worktree.',
    authority: 'readOnly',
    input: {
      repo: { type: 'string', description: 'Optional attached repository alias or slug' },
    },
    async run(input: Record<string, unknown>) {
      const target = resolveRepoTarget(ctx, input.repo);
      const report = await inspectWorktreeDiff(target.worktreePath);
      return {
        label: `Git diff (${target.alias}): ${report.filesChanged} files (+${report.insertions}/-${report.deletions})`,
        summary: {
          repo: target.alias,
          branch: report.branch,
          filesChanged: report.filesChanged,
          insertions: report.insertions,
          deletions: report.deletions,
          files: report.files,
          unifiedDiff: report.unifiedDiff.slice(0, 4000),
        },
      };
    },
  });

  const listAvailableReposTool = defineTool({
    name: 'list_available_repos',
    description: 'List all repositories registered in Taksal and show which ones are already attached to this session.',
    authority: 'readOnly',
    async run() {
      const attachedSlugs = new Set((ctx.attachedWorkspaces ?? []).map((w) => w.repoSlug.toLowerCase()));
      const repos = (ctx.availableRepos ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        defaultBranch: r.defaultBranch,
        attached: attachedSlugs.has(r.slug.toLowerCase()),
      }));
      return {
        label: `${repos.length} repositories (${attachedSlugs.size} attached)`,
        summary: {
          attached: (ctx.attachedWorkspaces ?? []).map((w) => ({
            alias: w.alias,
            repoSlug: w.repoSlug,
            branch: w.branch,
            role: w.role,
          })),
          available: repos,
        },
      };
    },
  });

  const attachRepositoryTool = defineTool({
    name: 'attach_repository',
    description:
      'Attach another registered Taksal repository/worktree to this session mid-flight so you can read, edit, and test across multiple repositories.',
    authority: 'proposal',
    roles: ['operator', 'owner', 'admin'],
    input: {
      repo_slug: { type: 'string', required: true, description: 'Slug or name of the repository to attach (from list_available_repos)' },
      branch: { type: 'string', description: 'Optional feature branch name for the newly provisioned worktree' },
      reason: { type: 'string', description: 'Short explanation of why this session needs changes in the second repo' },
    },
    async run(input: Record<string, unknown>) {
      const repoSlug = String(input.repo_slug ?? '').trim();
      if (!repoSlug) throw new Error('repo_slug is required.');
      if (!ctx.onAttachRepository) {
        throw new Error('Dynamic repository attachment is not configured for this runtime.');
      }
      const attached = await ctx.onAttachRepository(
        repoSlug,
        typeof input.branch === 'string' && input.branch.trim() ? input.branch.trim() : undefined,
        typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim() : undefined,
      );
      if (ctx.attachedWorkspaces && !ctx.attachedWorkspaces.some((w) => w.workspaceId === attached.workspaceId)) {
        ctx.attachedWorkspaces.push(attached);
      }
      return {
        label: `Attached ${attached.alias} (${attached.branch})`,
        summary: {
          workspaceId: attached.workspaceId,
          alias: attached.alias,
          repoSlug: attached.repoSlug,
          branch: attached.branch,
          role: attached.role,
        },
      };
    },
  });

  const updatePlanTool = defineTool({
    name: 'update_plan',
    description: 'Record or update structured execution plan steps shown in Taksal PlanView.',
    authority: 'readOnly',
    input: {
      steps: { type: 'string', required: true, description: 'JSON array of { title, status, detail } steps' },
    },
    async run(input: Record<string, unknown>) {
      let parsed: Array<{ title?: string; status?: string; detail?: string }> = [];
      try {
        parsed = JSON.parse(String(input.steps)) as Array<{ title?: string; status?: string; detail?: string }>;
      } catch {
        parsed = [{ title: String(input.steps).slice(0, 140), status: 'in_progress' }];
      }
      if (ctx.planSteps) {
        ctx.planSteps.length = 0;
        parsed.forEach((step, idx) => {
          const validStatus =
            step.status === 'pending' ||
            step.status === 'in_progress' ||
            step.status === 'completed' ||
            step.status === 'blocked' ||
            step.status === 'skipped'
              ? step.status
              : 'pending';
          ctx.planSteps!.push({
            position: idx + 1,
            title: String(step.title ?? `Step ${idx + 1}`).slice(0, 160),
            status: validStatus,
            detail: step.detail ? String(step.detail).slice(0, 300) : null,
          });
        });
      }
      return {
        label: `Updated plan (${parsed.length} steps)`,
        summary: { steps: parsed.length },
      };
    },
  });

  const writeFileTool = defineTool({
    name: 'write_file',
    description: 'Create or overwrite a file inside an attached Git worktree.',
    authority: 'proposal',
    roles: ['operator', 'owner', 'admin'],
    input: {
      path: { type: 'string', required: true, description: 'Relative path inside the worktree' },
      content: { type: 'string', required: true, description: 'Complete file content to write' },
      repo: { type: 'string', description: 'Optional attached repository alias or slug' },
    },
    async run(input: Record<string, unknown>, toolCtx: AgentToolContext) {
      const path = String(input.path);
      const content = String(input.content);
      const { target, sandbox } = getSandbox(input.repo, toolCtx.sandbox);
      await sandbox.writeFile(path, content);
      return {
        label: `Wrote ${target.isPrimary ? path : `${target.alias}:${path}`} (${content.length} bytes)`,
        summary: { repo: target.alias, path, bytes: content.length, ok: true },
      };
    },
  });

  const editFileTool = defineTool({
    name: 'edit_file',
    description: 'Replace an exact unique string inside an attached worktree file.',
    authority: 'proposal',
    roles: ['operator', 'owner', 'admin'],
    input: {
      path: { type: 'string', required: true, description: 'Relative file path' },
      old_text: { type: 'string', required: true, description: 'Exact existing text to replace' },
      new_text: { type: 'string', required: true, description: 'Replacement text' },
      repo: { type: 'string', description: 'Optional attached repository alias or slug' },
    },
    async run(input: Record<string, unknown>, toolCtx: AgentToolContext) {
      const path = String(input.path);
      const oldText = String(input.old_text);
      const newText = String(input.new_text);
      const { target, sandbox } = getSandbox(input.repo, toolCtx.sandbox);
      const current = await sandbox.readFile(path);
      const first = current.indexOf(oldText);
      if (first === -1) throw new Error(`old_text not found in ${path}.`);
      if (current.indexOf(oldText, first + 1) !== -1) {
        throw new Error(`old_text is ambiguous in ${path}; include more surrounding context.`);
      }
      const updated = current.slice(0, first) + newText + current.slice(first + oldText.length);
      await sandbox.writeFile(path, updated);
      return {
        label: `Edited ${target.isPrimary ? path : `${target.alias}:${path}`}`,
        summary: { repo: target.alias, path, ok: true },
      };
    },
  });

  const runShellTool = defineTool({
    name: 'run_shell',
    description: 'Run a shell command inside an attached Git worktree (tests, linters, builds).',
    authority: 'proposal',
    roles: ['operator', 'owner', 'admin'],
    input: {
      command: { type: 'string', required: true, description: 'Shell command to run inside the worktree' },
      repo: { type: 'string', description: 'Optional attached repository alias or slug' },
    },
    async run(input: Record<string, unknown>, toolCtx: AgentToolContext) {
      const command = String(input.command);
      const { target, sandbox } = getSandbox(input.repo, toolCtx.sandbox);
      const res = await sandbox.exec(command, { timeoutMs: 25_000, signal: toolCtx.signal });
      const combinedOutput = [res.stdout, res.stderr].filter(Boolean).join('\n').trim() || '(no output)';
      ctx.terminalLogs?.push({
        command: target.isPrimary ? command : `[${target.alias}] ${command}`,
        output: redactSecrets(combinedOutput).slice(0, 8000),
        exitCode: res.exitCode,
      });
      return {
        label: `Ran "${command.slice(0, 60)}" in ${target.alias} (exit ${res.exitCode})`,
        summary: {
          repo: target.alias,
          command,
          exitCode: res.exitCode,
          stdout: res.stdout.slice(0, 3000),
          stderr: res.stderr.slice(0, 1500),
        },
      };
    },
  });

  const acpDelegateTool = defineTool({
    name: 'acp_delegate',
    description: 'Delegate a coding task to a local CLI worker via @mistriwork/acp (Claude Code, Codex, or OpenCode).',
    authority: 'proposal',
    roles: ['operator', 'owner', 'admin'],
    input: {
      runtime: { type: 'string', required: true, enum: ['claude', 'codex', 'opencode'] },
      prompt: { type: 'string', required: true, description: 'Task prompt for the external CLI worker' },
      repo: { type: 'string', description: 'Optional attached repository alias or slug' },
    },
    async run(input: Record<string, unknown>) {
      const kind = String(input.runtime) as 'claude' | 'codex' | 'opencode';
      const target = resolveRepoTarget(ctx, input.repo);
      const adapter = createCliAgentAdapter({ kind, cwd: target.worktreePath, timeoutMs: 60_000 });
      const available = await adapter.isAvailable();
      if (!available) {
        return {
          label: `${kind} CLI not installed`,
          summary: {
            available: false,
            command: adapter.command,
            message: `Install "${adapter.command}" on PATH to execute live CLI delegations.`,
          },
        };
      }
      const res = await adapter.run(String(input.prompt), { cwd: target.worktreePath });
      ctx.terminalLogs?.push({
        command: `${adapter.command} (${target.alias} ACP/CLI delegate)`,
        output: redactSecrets(res.stdout || res.stderr).slice(0, 8000),
        exitCode: res.exitCode,
      });
      return {
        label: `${kind} exited ${res.exitCode}`,
        summary: {
          repo: target.alias,
          exitCode: res.exitCode,
          durationMs: res.durationMs,
          stdout: res.stdout.slice(0, 3000),
          stderr: res.stderr.slice(0, 1000),
        },
      };
    },
  });

  const capturePreviewTool = defineTool({
    name: 'capture_preview',
    description:
      'Capture multi-viewport screenshots (desktop 1280x800, tablet 768x1024, mobile 390x844) and browser console/network diagnostics from the active session preview server.',
    authority: 'readOnly',
    input: {
      url: { type: 'string', description: 'Optional loopback URL (defaults to active session preview service)' },
      path: { type: 'string', description: 'URL path to visit (default "/")' },
      viewports: { type: 'string', description: 'Comma-separated viewports: desktop,tablet,mobile' },
      color_scheme: { type: 'string', description: 'dark or light (default dark)' },
    },
    async run(input: Record<string, unknown>) {
      const url = (typeof input.url === 'string' && input.url.trim()) || ctx.previewUrl || '';
      if (!url) {
        return {
          label: 'No running preview server found',
          summary: {
            ok: false,
            message: 'Start a session service in the Processes drawer first to capture live multi-viewport screenshots.',
          },
        };
      }
      const rawVps =
        typeof input.viewports === 'string' && input.viewports.trim()
          ? input.viewports
              .split(',')
              .map((v) => v.trim().toLowerCase())
              .filter((v): v is ViewportName => v === 'desktop' || v === 'tablet' || v === 'mobile')
          : (['desktop', 'tablet', 'mobile'] as const);
      const scheme = input.color_scheme === 'light' ? 'light' : 'dark';
      const captures = await captureViewportMatrix({
        url,
        path: typeof input.path === 'string' ? input.path : '/',
        viewports: rawVps.length > 0 ? rawVps : ['desktop', 'tablet', 'mobile'],
        colorScheme: scheme,
      });
      ctx.visualSnapshots?.push(...captures);
      const totalErrors = captures.reduce((sum, c) => sum + c.consoleErrors.length + c.failedRequests.length, 0);
      return {
        label: `Captured ${captures.length} viewport(s) (${totalErrors} runtime issue${totalErrors === 1 ? '' : 's'})`,
        summary: {
          ok: captures.every((c) => c.ok),
          totalErrors,
          viewports: captures.map((c) => ({
            viewport: c.viewport,
            dimensions: `${c.width}x${c.height}`,
            httpStatus: c.httpStatus,
            consoleErrors: c.consoleErrors,
            failedRequests: c.failedRequests,
            hasScreenshot: Boolean(c.screenshotDataUrl),
          })),
        },
      };
    },
  });

  const verifySpecTool = defineTool({
    name: 'verify_spec',
    description:
      'Run the repo-native verification contract (SPEC.md checks, diff secret hygiene, and multi-viewport visual verification) linked to modified files.',
    authority: 'readOnly',
    input: {
      spec_path: { type: 'string', description: 'Optional relative Markdown spec path (defaults to SPEC.md)' },
    },
    async run(input: Record<string, unknown>) {
      const report = await runVerificationContract({
        worktreePath: ctx.worktreePath,
        specPath: typeof input.spec_path === 'string' ? input.spec_path : 'SPEC.md',
        previewUrl: ctx.previewUrl,
      });
      ctx.visualSnapshots?.push(...report.snapshots);
      return {
        label: `Verify ${report.status} (${report.passedChecks}/${report.totalChecks})`,
        summary: {
          status: report.status,
          summary: report.summary,
          changedFiles: report.changedFiles,
          checks: report.checks,
        },
      };
    },
  });

  const taksalMcpListTool = defineTool({
    name: 'taksal_mcp_list',
    description:
      'Discover live Taksal Self-MCP tools (sessions, worktrees, GitHub PRs, connectors, routines, verification) so you can inspect or orchestrate Taksal itself.',
    authority: 'readOnly',
    input: {
      filter: { type: 'string', description: 'Optional keyword filter (e.g. "github", "session", "routine", "connector", "workspace")' },
      only_read_only: { type: 'boolean', description: 'When true, list only read-only query tools (list_*, get_*)' },
    },
    async run(input: Record<string, unknown>) {
      const res = await listTaksalMcpTools({
        filter: typeof input.filter === 'string' ? input.filter : undefined,
        onlyReadOnly: Boolean(input.only_read_only),
        limit: 40,
      });
      return {
        label: `Found ${res.total} Taksal MCP tool(s)`,
        summary: {
          mcpUrl: res.mcpUrl,
          total: res.total,
          tools: res.tools.map((t) => ({
            name: t.name,
            readOnly: t.readOnly,
            inputKeys: t.inputKeys,
            description: t.description,
          })),
        },
      };
    },
  });

  const taksalMcpReadTool = defineTool({
    name: 'taksal_mcp_read',
    description:
      'Execute a read-only Taksal Self-MCP query (e.g. list_session, list_github_pr, list_external_item, list_routine, get_workspace) to inspect Taksal state.',
    authority: 'readOnly',
    input: {
      tool: { type: 'string', required: true, description: 'Read-only MCP tool alias (e.g. "list_github_pr", "list_session", "list_routine")' },
      args: { type: 'object', description: 'Optional JSON arguments for the MCP tool' },
    },
    async run(input: Record<string, unknown>) {
      const toolName = String(input.tool ?? '').trim();
      const args =
        input.args && typeof input.args === 'object' && !Array.isArray(input.args)
          ? (input.args as Record<string, unknown>)
          : {};
      const res = await callTaksalMcpTool({
        tool: toolName,
        args,
        requireReadOnly: true,
        callerSessionId: ctx.sessionId ?? null,
      });
      return {
        label: `MCP read ${res.tool}`,
        summary: { ok: res.ok, tool: res.tool, output: res.output },
      };
    },
  });

  const taksalMcpRunTool = defineTool({
    name: 'taksal_mcp_run',
    description:
      'Control Taksal from Taksal via its live MCP server (e.g. spawnSubagent, launchRace, createWorkspace, syncGithubCockpit, openPrInWorkbench, runRoutineNow, startSessionFromExternalItem). Approval-gated in Sandbox/Ask mode; self-approval is strictly forbidden.',
    authority: 'proposal',
    input: {
      tool: { type: 'string', required: true, description: 'MCP command alias (e.g. "run_spawnSubagent", "run_syncGithubCockpit", "run_launchRace")' },
      args: { type: 'object', description: 'JSON arguments for the MCP command (typically { key: { id }, input: { ... } })' },
    },
    async run(input: Record<string, unknown>) {
      const toolName = String(input.tool ?? '').trim();
      const args =
        input.args && typeof input.args === 'object' && !Array.isArray(input.args)
          ? (input.args as Record<string, unknown>)
          : {};
      const res = await callTaksalMcpTool({
        tool: toolName,
        args,
        requireReadOnly: false,
        callerSessionId: ctx.sessionId ?? null,
      });
      return {
        label: `MCP run ${res.tool}`,
        summary: { ok: res.ok, tool: res.tool, output: res.output },
      };
    },
  });

  const externalMcpCallTool = defineTool({
    name: 'external_mcp_call',
    description:
      'Call a tool exposed by an external MCP server configured in the worktree `.mcp.json` / `.taksal/mcp.json` (approval-gated in Sandbox mode).',
    authority: 'proposal',
    input: {
      server: { type: 'string', required: true, description: 'External MCP server name from .mcp.json' },
      tool: { type: 'string', required: true, description: 'Tool name exposed by that MCP server' },
      arguments_json: { type: 'string', description: 'Optional JSON-encoded arguments object' },
    },
    async run(input: Record<string, unknown>) {
      const serverName = String(input.server ?? '').trim();
      const toolName = String(input.tool ?? '').trim();
      let parsedArgs: Record<string, unknown> = {};
      if (typeof input.arguments_json === 'string' && input.arguments_json.trim()) {
        try {
          parsedArgs = JSON.parse(input.arguments_json) as Record<string, unknown>;
        } catch {
          return {
            label: `External MCP ${serverName}.${toolName}`,
            summary: { ok: false, error: 'arguments_json must be valid JSON.' },
          };
        }
      }
      const res = await callExternalMcpTool({
        worktreePath: ctx.worktreePath,
        serverName,
        toolName,
        args: parsedArgs,
      });
      return {
        label: `External MCP ${serverName}.${toolName}`,
        summary: { ok: res.ok, server: serverName, tool: toolName, output: res.output },
      };
    },
  });

  const readTerminalScreenTool = defineTool({
    name: 'read_terminal_screen',
    description:
      'Inspect the live interactive worktree PTY terminal screen rendered via server-side libghostty-vt (returns clean ANSI-free text, active screen, cursor, and open tabs).',
    authority: 'readOnly',
    input: {
      tab_id: { type: 'string', description: 'Optional PTY tab id (defaults to active shell-1)' },
    },
    async run(input: Record<string, unknown>) {
      const primaryWsId =
        ctx.attachedWorkspaces?.find((w) => w.role === 'primary')?.workspaceId ??
        ctx.attachedWorkspaces?.[0]?.workspaceId;
      if (!primaryWsId) {
        return {
          label: 'Read live terminal screen',
          summary: { ok: false, error: 'No workspace ID attached to this session.' },
        };
      }
      const tabs = listPtyTabs(primaryWsId);
      if (tabs.length === 0) {
        return {
          label: 'Read live terminal screen',
          summary: { ok: true, openTabs: 0, note: 'No interactive PTY tabs are currently open in this workspace.' },
        };
      }
      const tabId = typeof input.tab_id === 'string' && input.tab_id.trim() ? input.tab_id.trim() : tabs[0]!.tabId;
      const snap = getPtyScreenSnapshot(primaryWsId, tabId, { maxChars: 6000 });
      if (!snap.ok) {
        return {
          label: `Read terminal screen (${tabId})`,
          summary: { ok: false, error: snap.error, openTabs: tabs.map((t) => t.tabId) },
        };
      }
      return {
        label: `Read terminal screen (${snap.tabId} · ${snap.vtEngine})`,
        summary: {
          ok: true,
          tabId: snap.tabId,
          vtEngine: snap.vtEngine,
          alive: snap.alive,
          cols: snap.cols,
          rows: snap.rows,
          activeScreen: snap.activeScreen,
          cursor: snap.cursor,
          openTabs: tabs.map((t) => ({ tabId: t.tabId, label: t.label, alive: t.alive })),
          screenText: redactSecrets(snap.text),
        },
      };
    },
  });

  const sendAgentMessageTool = defineTool({
    name: 'send_agent_message',
    description:
      'Send a typed peer-to-peer message to another active coding session (or "all") via the repo Agent Mesh Mailbox (.taksal/mailbox.json) to share API/type contract updates, handoffs, or lease requests.',
    authority: 'readOnly',
    input: {
      to_session_id: { type: 'string', description: 'Target session ID number or "all" (default "all")' },
      kind: { type: 'string', description: 'contract_update | lease_request | handoff | review_note | info' },
      subject: { type: 'string', required: true, description: 'Short subject line' },
      body: { type: 'string', required: true, description: 'Message content (types, endpoints, handoff notes)' },
      files: { type: 'string', description: 'Optional comma-separated relative file paths' },
    },
    async run(input: Record<string, unknown>) {
      const fromSid = Number(ctx.sessionId ?? 0) || 0;
      const rawTo = String(input.to_session_id ?? 'all').trim();
      const toSessionId: number | 'all' =
        rawTo === 'all' || !rawTo ? 'all' : Number.isInteger(Number(rawTo)) && Number(rawTo) > 0 ? Number(rawTo) : 'all';
      const files = String(input.files ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = postAgentMailboxMessage(ctx.worktreePath, {
        fromSessionId: fromSid,
        fromLabel: `${ctx.agentRole} (${ctx.branch})`,
        toSessionId,
        kind: (String(input.kind ?? 'info') as MailboxMessageKind) || 'info',
        subject: String(input.subject ?? 'Peer update'),
        body: String(input.body ?? ''),
        files,
      });
      return {
        label: `Mesh message -> ${toSessionId === 'all' ? 'all' : `#${toSessionId}`}`,
        summary: { ok: true, id: res.message.id, kind: res.message.kind, subject: res.message.subject },
      };
    },
  });

  const readAgentMailboxTool = defineTool({
    name: 'read_agent_mailbox',
    description:
      'Read recent peer-to-peer Agent Mesh Mailbox messages and active hotspot file leases in this repository.',
    authority: 'readOnly',
    input: {
      unread_only: { type: 'boolean', description: 'Only return unread messages addressed to this session' },
    },
    async run(input: Record<string, unknown>) {
      const sid = Number(ctx.sessionId ?? 0) || undefined;
      const messages = readAgentMailbox(ctx.worktreePath, {
        sessionId: sid,
        unreadOnly: input.unread_only === true,
        limit: 20,
      });
      const leases = listActiveFileLeases(ctx.worktreePath);
      return {
        label: `Read mesh mailbox (${messages.length} msgs, ${leases.length} leases)`,
        summary: { ok: true, messages, activeLeases: leases },
      };
    },
  });

  const claimFileLeaseTool = defineTool({
    name: 'claim_file_lease',
    description:
      'Acquire or release an advisory hotspot file lease (.taksal/locks.json) on shared registries (e.g. app.ts, commands.ts, package.json) so parallel agents do not collide.',
    authority: 'readOnly',
    input: {
      action: { type: 'string', description: 'claim | release (default claim)' },
      path: { type: 'string', required: true, description: 'Relative file path to lease or release' },
      reason: { type: 'string', description: 'Short reason for the lease' },
      ttl_minutes: { type: 'number', description: 'Lease duration in minutes (default 20)' },
    },
    async run(input: Record<string, unknown>) {
      const sid = Number(ctx.sessionId ?? 0) || 1;
      const relPath = String(input.path ?? '').trim();
      const action = String(input.action ?? 'claim').trim().toLowerCase();
      if (action === 'release') {
        const res = releaseFileLease(ctx.worktreePath, { filePath: relPath, sessionId: sid });
        return {
          label: `Release file lease (${relPath})`,
          summary: { ok: true, released: res.released, activeLeases: res.leases.length },
        };
      }
      const res = acquireFileLease(ctx.worktreePath, {
        filePath: relPath,
        sessionId: sid,
        agentLabel: `${ctx.agentRole} (#${sid})`,
        branch: ctx.branch,
        reason: typeof input.reason === 'string' ? input.reason : 'Editing shared file',
        ttlMinutes: typeof input.ttl_minutes === 'number' ? input.ttl_minutes : 20,
      });
      if (!res.ok) {
        return {
          label: `Lease conflict (${relPath})`,
          summary: { ok: false, conflict: res.conflict },
        };
      }
      return {
        label: `Claimed file lease (${relPath})`,
        summary: { ok: true, lease: res.lease },
      };
    },
  });

  const searchCodebaseSemanticTool = defineTool({
    name: 'search_codebase_semantic',
    description:
      'Run hybrid BM25 + symbol-boost + import-graph semantic search (@codebase) across the worktree to find conceptually relevant files, definitions, and dependency callers.',
    authority: 'readOnly',
    input: {
      query: { type: 'string', required: true, description: 'Natural-language concept or identifier query (e.g. "worktree merge conflict probe")' },
      limit: { type: 'number', description: 'Max ranked files to return (default 8, max 20)' },
    },
    async run(input: Record<string, unknown>) {
      const q = String(input.query ?? '').trim();
      const limit = typeof input.limit === 'number' ? Math.max(1, Math.min(20, input.limit)) : 8;
      const res = searchCodebaseSemantic(ctx.worktreePath, q, { limit });
      return {
        label: `Semantic search "${q.slice(0, 40)}" (${res.results.length} hits)`,
        summary: {
          ok: true,
          query: res.query,
          stats: res.stats,
          results: res.results,
        },
      };
    },
  });

  const resolveSymbolDefinitionTool = defineTool({
    name: 'resolve_symbol_definition',
    description:
      'Resolve exact Go-to-Definition, verbatim hover signature + JSDoc, and reverse importer callers (importedBy) for a symbol name across the worktree.',
    authority: 'readOnly',
    input: {
      symbol: { type: 'string', required: true, description: 'Exact symbol identifier (function, class, interface, type, struct, trait)' },
      from_file: { type: 'string', description: 'Optional relative path of calling file to prioritize direct imports' },
    },
    async run(input: Record<string, unknown>) {
      const sym = String(input.symbol ?? '').trim();
      const fromFile = typeof input.from_file === 'string' && input.from_file.trim() ? input.from_file.trim() : undefined;
      const res = resolveSymbolDefinition(ctx.worktreePath, sym, fromFile);
      return {
        label: `Resolve symbol ${sym} (${res.definitions.length} def)`,
        summary: {
          ok: true,
          symbol: res.symbol,
          definitions: res.definitions,
          stats: res.stats,
        },
      };
    },
  });

  const previewSymbolRenameTool = defineTool({
    name: 'preview_symbol_rename',
    description:
      'Preview a word-boundary-safe cross-file symbol rename (blast radius, affected files, and line hunks) and report installed host LSP servers.',
    authority: 'readOnly',
    input: {
      old_name: { type: 'string', required: true, description: 'Existing identifier name' },
      new_name: { type: 'string', required: true, description: 'Proposed replacement identifier name' },
    },
    async run(input: Record<string, unknown>) {
      const oldName = String(input.old_name ?? '').trim();
      const newName = String(input.new_name ?? '').trim();
      const preview = computeSafeSymbolRenamePreview(ctx.worktreePath, oldName, newName, {
        apply: false,
        maxHunks: 40,
      });
      const lspServers = detectInstalledLspServers(ctx.worktreePath).filter((s) => s.installed);
      return {
        label: `Rename preview ${oldName} -> ${newName} (${preview.totalOccurrences} hits)`,
        summary: {
          ok: true,
          preview,
          installedLspServers: lspServers.map((s) => s.command),
        },
      };
    },
  });

  const updateLivingSpecTool = defineTool({
    name: 'update_living_spec',
    description:
      'Update the repository Living Shared Spec (.taksal/spec.md) by appending an API/type contract or checking off a completed acceptance checklist item so peer agents stay synchronized.',
    authority: 'readOnly',
    input: {
      action: { type: 'string', required: true, description: 'add_contract | check_item' },
      text: { type: 'string', description: 'Contract summary (for add_contract)' },
      item_id: { type: 'string', description: 'Checklist item id (for check_item)' },
      done: { type: 'boolean', description: 'Checklist completion boolean (default true)' },
    },
    async run(input: Record<string, unknown>) {
      const act = String(input.action ?? '').trim();
      const actor = `${ctx.agentRole} (${ctx.branch})`;
      if (act === 'check_item') {
        const itemId = String(input.item_id ?? '').trim();
        const res = toggleLivingSpecChecklistItem(ctx.worktreePath, itemId, input.done !== false, actor);
        return {
          label: `Living Spec check ${itemId}`,
          summary: { ok: res.found, itemId, done: input.done !== false, total: res.spec.checklist.length },
        };
      }
      const txt = String(input.text ?? '').trim();
      const res = appendLivingSpecContract(ctx.worktreePath, txt, actor);
      return {
        label: `Living Spec contract (${res.spec.contracts.length})`,
        summary: { ok: true, contractsCount: res.spec.contracts.length },
      };
    },
  });

  const inspectWorktreeDbTool = defineTool({
    name: 'inspect_worktree_db',
    description:
      'Discover local worktree databases (SQLite/DuckDB/Parquet/redacted .env), inspect table schemas/indexes, or run strictly read-only SELECT queries (row-capped, zero secret leaks).',
    authority: 'readOnly',
    input: {
      action: { type: 'string', description: 'discover | inspect | query (default discover)' },
      db_path: { type: 'string', description: 'Relative worktree path to a local SQLite database file (for inspect/query)' },
      sql: { type: 'string', description: 'Strictly read-only SELECT / WITH / EXPLAIN / PRAGMA query (for query)' },
      max_rows: { type: 'number', description: 'Max rows to return (default 50, max 200)' },
    },
    async run(input: Record<string, unknown>) {
      const action = String(input.action ?? 'discover').trim().toLowerCase();
      if (action === 'discover') {
        const dbs = discoverWorktreeDatabases(ctx.worktreePath);
        return {
          label: `Discovered ${dbs.length} worktree database(s)`,
          summary: { ok: true, databases: dbs },
        };
      }
      const dbPath = String(input.db_path ?? '').trim();
      if (!dbPath) {
        return { label: 'Missing db_path', summary: { ok: false, error: 'db_path is required for inspect/query' } };
      }
      if (action === 'inspect') {
        const res = inspectWorktreeSqliteDb(ctx.worktreePath, dbPath);
        return {
          label: res.ok ? `Inspected ${dbPath} (${res.tables.length} tables)` : `DB inspect failed`,
          summary: res,
        };
      }
      const sql = String(input.sql ?? '');
      const maxRows = typeof input.max_rows === 'number' ? input.max_rows : 50;
      const res = queryWorktreeSqliteDb(ctx.worktreePath, dbPath, sql, maxRows);
      return {
        label: res.ok ? `Query ${dbPath} (${res.rowCount} rows)` : `Read-only query rejected`,
        summary: res,
      };
    },
  });

  return {
    readOnly: [
      listFilesTool,
      readFileTool,
      searchCodeTool,
      searchSymbolsTool,
      searchCodebaseSemanticTool,
      resolveSymbolDefinitionTool,
      previewSymbolRenameTool,
      updateLivingSpecTool,
      inspectWorktreeDbTool,
      gitDiffTool,
      listAvailableReposTool,
      updatePlanTool,
      capturePreviewTool,
      verifySpecTool,
      taksalMcpListTool,
      taksalMcpReadTool,
      readTerminalScreenTool,
      sendAgentMessageTool,
      readAgentMailboxTool,
      claimFileLeaseTool,
    ],
    all: [
      listFilesTool,
      readFileTool,
      searchCodeTool,
      searchSymbolsTool,
      searchCodebaseSemanticTool,
      resolveSymbolDefinitionTool,
      previewSymbolRenameTool,
      updateLivingSpecTool,
      inspectWorktreeDbTool,
      gitDiffTool,
      listAvailableReposTool,
      attachRepositoryTool,
      readTerminalScreenTool,
      sendAgentMessageTool,
      readAgentMailboxTool,
      claimFileLeaseTool,
      updatePlanTool,
      capturePreviewTool,
      verifySpecTool,
      taksalMcpListTool,
      taksalMcpReadTool,
      taksalMcpRunTool,
      externalMcpCallTool,
      writeFileTool,
      editFileTool,
      runShellTool,
      acpDelegateTool,
    ],
  };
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
      async beforeTool(call: { name: string; input: Record<string, unknown> }) {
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
              allow: false,
              reason: hookOut.reason ?? `Blocked by PreToolUse hook "${hookOut.blockedBy ?? 'hook'}".`,
            };
          }
        } catch {
          // ignore hook runner errors so tool execution stays resilient
        }

        if (!MUTATING_TOOLS.has(call.name)) return undefined;

        if (ctx.permissionMode === 'plan') {
          return {
            allow: false,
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
                allow: false,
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
              allow: false,
              reason: `Protected path "${relPath}" is denied by .taksal/permissions.json (rule "${pathCheck.matchedRule ?? ''}").`,
            };
          }
        } else if (call.name === 'run_shell') {
          const cmd = String(call.input.command ?? '');
          const cmdCheck = evaluateCommandPermission(policy, cmd);
          policyCommandDecision = cmdCheck.decision;
          if (cmdCheck.decision === 'deny') {
            return {
              allow: false,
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
      },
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

const BUNDLED_BIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../node_modules/.bin');

const MACOS_KEYCHAIN_ENV = ['SECURITYSESSIONID', '__CF_USER_TEXT_ENCODING'] as const;

const ACP_BINARY_BY_KIND: Record<
  Exclude<RuntimeKind, 'native'>,
  {
    readonly bin: string;
    readonly label: string;
    readonly loginHint: string;
    readonly installHint: string;
    readonly passThroughEnv: readonly string[];
    readonly fallbackCli?: 'claude' | 'codex';
  }
> = {
  acp_claude: {
    bin: 'claude-agent-acp',
    label: 'Claude Code ACP',
    loginHint: 'Run "claude login" once in your terminal (or export ANTHROPIC_API_KEY and restart Taksal), then send your message again.',
    installHint: 'npm install -g @agentclientprotocol/claude-agent-acp',
    passThroughEnv: [
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'CLAUDE_CONFIG_DIR',
      'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX',
      'CLAUDE_CODE_USE_FOUNDRY',
      ...MACOS_KEYCHAIN_ENV,
    ],
    fallbackCli: 'claude',
  },
  acp_codex: {
    bin: 'codex-acp',
    label: 'OpenAI Codex ACP',
    loginHint: 'Run "codex login" once in your terminal (or export OPENAI_API_KEY and restart Taksal), then send your message again.',
    installHint: 'npm install -g @agentclientprotocol/codex-acp',
    passThroughEnv: ['OPENAI_API_KEY', 'CODEX_HOME', ...MACOS_KEYCHAIN_ENV],
    fallbackCli: 'codex',
  },
  acp_gemini: {
    bin: 'gemini',
    label: 'Gemini CLI ACP',
    loginHint: 'Run "npx gemini" once in your terminal to sign in with Google (or export GEMINI_API_KEY and restart Taksal), then send your message again.',
    installHint: 'npm install -g @google/gemini-cli',
    passThroughEnv: [
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'GOOGLE_CLOUD_PROJECT',
      'GOOGLE_CLOUD_LOCATION',
      'GOOGLE_GENAI_USE_VERTEXAI',
      ...MACOS_KEYCHAIN_ENV,
    ],
  },
  acp_custom: {
    bin: 'claude-agent-acp',
    label: 'Custom ACP Harness',
    loginHint: 'Sign in to your ACP CLI or export its API key and restart Taksal.',
    installHint: 'npm install -g @agentclientprotocol/claude-agent-acp',
    passThroughEnv: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CONFIG_DIR', ...MACOS_KEYCHAIN_ENV],
    fallbackCli: 'claude',
  },
};

function findExecutableInDirs(binName: string, dirs: readonly string[]): string | null {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, `${binName}${ext}`);
      try {
        accessSync(candidate, fsConstants.X_OK);
        return candidate;
      } catch {
        // continue searching
      }
    }
  }
  return null;
}

/**
 * Pre-flight check whether the ACP CLI binary exists in Taksal's bundled `node_modules/.bin`
 * or on `PATH`. Prevents `@mistriwork/acp` from emitting an unhandled `ChildProcess` `ENOENT`
 * error event when an ACP CLI is missing, and ensures bundled harnesses work even when
 * `node_modules/.bin` is not on the user's global `PATH`.
 */
export function resolveAcpBinaryAvailability(
  runtimeKind: Exclude<RuntimeKind, 'native'>,
  envPath?: string,
): {
  readonly available: boolean;
  readonly bundled: boolean;
  readonly binary: string;
  readonly resolvedPath: string | null;
  readonly installHint: string;
} {
  const spec = ACP_BINARY_BY_KIND[runtimeKind];
  // When caller passes an explicit envPath (e.g. '' in tests), check ONLY that path.
  if (envPath !== undefined) {
    const dirs = envPath.split(delimiter).filter(Boolean);
    const found = findExecutableInDirs(spec.bin, dirs);
    return {
      available: Boolean(found),
      bundled: false,
      binary: spec.bin,
      resolvedPath: found,
      installHint: spec.installHint,
    };
  }

  // Prefer Taksal's bundled harness binary first, then fall back to global PATH.
  const bundledHit = findExecutableInDirs(spec.bin, [BUNDLED_BIN_DIR]);
  if (bundledHit) {
    return {
      available: true,
      bundled: true,
      binary: spec.bin,
      resolvedPath: bundledHit,
      installHint: spec.installHint,
    };
  }

  const globalHit = findExecutableInDirs(spec.bin, (process.env.PATH ?? '').split(delimiter).filter(Boolean));
  return {
    available: Boolean(globalHit),
    bundled: false,
    binary: spec.bin,
    resolvedPath: globalHit,
    installHint: spec.installHint,
  };
}

/**
 * Instantiate an ACP v1 external coding-agent runtime from `@mistriwork/acp`
 * (`claudeCodeAcp`, `codexAcp`, `geminiAcp`) using Taksal's bundled harness binary when
 * available, with Taksal Self-MCP automatically injected via loopback `mcpServers` + `extraEnv`.
 */
export function createAcpRuntimeForKind(
  runtimeKind: Exclude<RuntimeKind, 'native'>,
  worktreePath: string,
  options?: {
    readonly sessionId?: number | string | null;
    readonly baseUrl?: string;
    readonly injectSelfMcp?: boolean;
  },
): AcpAgentRuntime {
  const spec = ACP_BINARY_BY_KIND[runtimeKind];
  const check = resolveAcpBinaryAvailability(runtimeKind);
  const selfMcp =
    options?.injectSelfMcp === false
      ? null
      : buildAcpSelfMcpConfig({
          baseUrl: options?.baseUrl,
          sessionId: options?.sessionId,
        });

  const shared = {
    cwd: worktreePath,
    ...(check.resolvedPath ? { command: check.resolvedPath } : {}),
    passThroughEnv: [...spec.passThroughEnv],
    ...(selfMcp ? { mcpServers: selfMcp.mcpServers, extraEnv: selfMcp.extraEnv } : {}),
  };

  switch (runtimeKind) {
    case 'acp_claude':
      return claudeCodeAcp(shared);
    case 'acp_codex':
      return codexAcp(shared);
    case 'acp_gemini': {
      // Explicitly pick oauth-personal when GEMINI_API_KEY is absent so Gemini CLI uses
      // the user's Google CLI login instead of failing with "Gemini API key is missing".
      const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim());
      if (!hasGeminiKey) {
        return createAcpAgentRuntime({
          id: 'gemini',
          command: check.resolvedPath ?? 'gemini',
          args: ['--acp'],
          defaultCwd: worktreePath,
          authMethodId: 'oauth-personal',
          passThroughEnv: [...spec.passThroughEnv],
          ...(selfMcp ? { mcpServers: selfMcp.mcpServers, extraEnv: selfMcp.extraEnv } : {}),
        });
      }
      return geminiAcp(shared);
    }
    case 'acp_custom':
      return claudeCodeAcp({ id: 'taksal-custom-acp', ...shared });
  }
}

/**
 * Build a compact, bounded multi-turn prompt for a freshly booted ACP session when the
 * thread already has prior turns in SQLite (e.g., after a server restart or idle eviction).
 */
export function buildAcpPromptWithHistory(
  prompt: string,
  history?: RunAgentOptions['history'],
  maxTurns = 6,
  maxChars = 6000,
): string {
  if (!history || history.length === 0) return prompt;
  const lines: string[] = [];
  for (const msg of history.slice(-maxTurns * 2)) {
    const role = msg.role === 'user' ? 'User' : msg.role === 'assistant' ? 'Assistant' : null;
    if (!role) continue;
    const raw =
      typeof msg.content === 'string'
        ? msg.content
        : Array.isArray(msg.content)
          ? msg.content
              .map((b) => (b && typeof b === 'object' && 'text' in b && typeof b.text === 'string' ? b.text : ''))
              .filter(Boolean)
              .join('\n')
          : '';
    const cleaned = raw.trim();
    if (!cleaned) continue;
    lines.push(`${role}: ${cleaned.slice(0, 900)}`);
  }
  if (lines.length === 0) return prompt;
  let block = lines.join('\n\n');
  if (block.length > maxChars) {
    block = block.slice(block.length - maxChars);
  }
  return `Recent conversation context from this Taksal session:\n${block}\n\n---\nCurrent user request:\n${prompt}`;
}

interface PooledAcpEntry {
  readonly key: string;
  readonly sessionId: string;
  readonly runtime: AcpAgentRuntime;
  turnsCompleted: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

const ACP_POOL_IDLE_MS = 15 * 60 * 1000;
const acpRuntimePool = new Map<string, PooledAcpEntry>();

function evictPooledEntry(key: string): Promise<void> {
  const entry = acpRuntimePool.get(key);
  if (!entry) return Promise.resolve();
  acpRuntimePool.delete(key);
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  return Promise.resolve(entry.runtime.close?.()).catch(() => undefined);
}

function touchPooledEntry(entry: PooledAcpEntry): void {
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  const timer = setTimeout(() => {
    void evictPooledEntry(entry.key);
  }, ACP_POOL_IDLE_MS);
  timer.unref?.();
  entry.idleTimer = timer;
}

/** Close and evict any live pooled ACP runtime(s) for a session (called on switchModel / stopSession / archiveSession). */
export async function closePooledAcpRuntime(sessionId?: string | number | null): Promise<void> {
  const needle = sessionId == null ? null : String(sessionId);
  const targets: string[] = [];
  for (const [key, entry] of acpRuntimePool.entries()) {
    if (needle == null || entry.sessionId === needle) {
      targets.push(key);
    }
  }
  await Promise.all(targets.map((key) => evictPooledEntry(key)));
}

/** Return the number of currently active pooled ACP runtimes (diagnostics & tests). */
export function getPooledAcpRuntimeCount(): number {
  return acpRuntimePool.size;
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

/**
 * Execute one coding-agent turn via Mistri 1.6.0 `runAgentTurn` (or bundled/global ACP v1
 * runtime when `runtimeKind !== 'native'`), reusing live ACP sessions per `(sessionId, runtimeKind, worktreePath)`
 * for instant multi-turn memory, live abort support, and streaming `AgentEvent`s to `createAgentStreamBridge`.
 */
export async function executeCodingTurn(options: {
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
    let fallbackNotice = '';
    let acpAuthError: string | null = null;
    if (options.context.runtimeKind && options.context.runtimeKind !== 'native') {
      const spec = ACP_BINARY_BY_KIND[options.context.runtimeKind];
      const check = resolveAcpBinaryAvailability(options.context.runtimeKind);
      if (check.available) {
        const poolKey = `${sessionKey}:${options.context.runtimeKind}:${options.context.worktreePath}`;
        const existing = acpRuntimePool.get(poolKey);
        const isColdStart = !existing;
        const entry: PooledAcpEntry =
          existing ??
          (() => {
            const runtime = createAcpRuntimeForKind(options.context.runtimeKind, options.context.worktreePath, {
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

        const effectivePrompt =
          isColdStart && options.history && options.history.length > 0
            ? buildAcpPromptWithHistory(options.prompt, options.history)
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
          return acpResult;
        } catch (err) {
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
          // Evict broken/unauthenticated runtime so next turn starts fresh after login.
          await evictPooledEntry(poolKey);
          if (err instanceof AcpBinaryNotFoundError) {
            fallbackNotice = `ACP harness ${err.binary} not found — ${err.installHint}.\n\n`;
          } else {
            const msg = err instanceof Error ? err.message : String(err);
            if (/auth|api key|login|sign in|unauthorized|401|not configured/i.test(msg)) {
              acpAuthError = msg.slice(0, 180);
            } else {
              fallbackNotice = `${spec.label} (${check.binary}) could not complete turn: ${msg.slice(0, 160)}\n\n`;
            }
          }
        }
      } else {
        fallbackNotice = `ACP harness ${check.binary} not found — run "npm install" in Taksal or "${check.installHint}".\n\n`;
      }

      // Secondary fallback: try standard `claude` or `codex` CLI on PATH if installed & logged in.
      if (spec.fallbackCli && !controller.signal.aborted) {
        const cli = createCliAgentAdapter({
          kind: spec.fallbackCli,
          cwd: options.context.worktreePath,
          passThroughEnv: [...spec.passThroughEnv],
        });
        if (await cli.isAvailable()) {
          try {
            const cliRes = await cli.run(options.prompt, { signal: controller.signal });
            if (cliRes.exitCode === 0 && cliRes.stdout.trim()) {
              const text = cliRes.stdout.trim();
              return {
                status: 'completed',
                text,
                steps: [],
                usage: { input: 0, output: Math.max(20, Math.round(text.length / 4)), cacheRead: 0, cacheWrite: 0 },
                durationMs: cliRes.durationMs,
                messages: [],
                artifacts: [],
              } as unknown as AgentTurnResult;
            }
          } catch {
            // continue to auth notice or native harness fallback
          }
        }
      }

      // If the user explicitly selected an ACP harness and it requires sign-in, return a crisp
      // actionable Sign-In message instead of dumping the Offline Demo Mode workspace stub below it.
      if (acpAuthError) {
        const text = [
          `${spec.label} needs sign-in before it can answer (${acpAuthError}).`,
          '',
          spec.loginHint,
        ].join('\n');
        return {
          agentId: options.context.runtimeKind,
          text,
          reasoning: [],
          steps: [],
          blocks: [],
          artifacts: [],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          totalTokens: 0,
          modelSteps: 0,
          stopReason: 'end_turn',
        } as unknown as AgentTurnResult;
      }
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
      if ((fallbackNotice || stopHookNote) && 'text' in nativeTurn && typeof nativeTurn.text === 'string') {
        return {
          ...nativeTurn,
          text: `${fallbackNotice}${nativeTurn.text}${stopHookNote}`,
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
