/**
 * Taksal Coding Agent Worktree Tool Definitions (`server/agentTools.ts`).
 *
 * Extracted cleanly in Wave 117 from `server/agent.ts` to keep tool schemas,
 * sandboxed file/shell/DB/LSP/MCP/Mesh executors, and multi-repo target resolution
 * modular and easy to evolve independently.
 */
import {
  claudeCodeAcp,
  codexAcp,
  createCliAgentAdapter,
  geminiAcp,
} from '@mistriwork/acp';
import {
  defineTool,
  type AgentToolContext,
} from '@mistriwork/mistri/agents';
import {
  indexWorktreeSymbols,
  inspectWorktreeDiff,
  listWorktreeFiles,
  openWorktreeSandbox,
  searchWorktreeFiles,
} from './worktree.ts';
import {
  discoverWorktreeDatabases,
  inspectWorktreeSqliteDb,
  queryWorktreeSqliteDb,
} from './worktreeDbExplorer.ts';
import {
  captureViewportMatrix,
  runVerificationContract,
  type ViewportName,
} from './verify.ts';
import { callTaksalMcpTool, listTaksalMcpTools } from './selfMcp.ts';
import { callExternalMcpTool, loadExternalMcpConfigs } from './mcpClient.ts';
import { resolveSymbolDefinition, searchCodebaseSemantic } from './codeIndex.ts';
import { computeSafeSymbolRenamePreview, detectInstalledLspServers } from './lspClient.ts';
import {
  appendLivingSpecContract,
  toggleLivingSpecChecklistItem,
} from './livingSpec.ts';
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
import { probeOsSandbox, runInOsSandbox } from './osSandbox.ts';
import { loadRepoPermissionPolicy } from './permissions.ts';
import { notifyWorktreeChanged } from './worktreeWatcher.ts';
import {
  redactSecrets,
  resolveRepoTarget,
  type CodingAgentRunContext,
} from './agent.ts';

export function buildWorktreeTools(ctx: CodingAgentRunContext) {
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
      notifyWorktreeChanged(target.worktreePath, path);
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
      notifyWorktreeChanged(target.worktreePath, path);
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
      const repoPolicy = loadRepoPermissionPolicy(target.worktreePath).policy;
      const wantOsSandbox = ctx.osSandboxShell ?? repoPolicy.sandboxShell === 'os';
      const networkMode = ctx.osSandboxNetwork ?? repoPolicy.sandboxNetwork ?? 'none';

      let exitCode = 0;
      let stdout = '';
      let stderr = '';
      let sandboxEngine: 'host' | 'bwrap' | 'sandbox-exec' = 'host';
      let engineBadge = '';

      if (wantOsSandbox) {
        const probe = probeOsSandbox();
        if (probe.available && probe.engine !== 'none') {
          const osRes = await runInOsSandbox({
            worktreePath: target.worktreePath,
            command,
            networkMode,
            timeoutMs: 25_000,
          });
          exitCode = osRes.exitCode;
          stdout = osRes.stdout;
          stderr = osRes.stderr;
          sandboxEngine = probe.engine;
          engineBadge = `[${probe.engine}] `;
        } else {
          const res = await sandbox.exec(command, { timeoutMs: 25_000, signal: toolCtx.signal });
          exitCode = res.exitCode;
          stdout = res.stdout;
          stderr = res.stderr;
          sandboxEngine = 'host';
          engineBadge = '[host fallback] ';
        }
      } else {
        const res = await sandbox.exec(command, { timeoutMs: 25_000, signal: toolCtx.signal });
        exitCode = res.exitCode;
        stdout = res.stdout;
        stderr = res.stderr;
      }

      if (exitCode === 0) {
        notifyWorktreeChanged(target.worktreePath, '.');
      }

      const combinedOutput = [stdout, stderr].filter(Boolean).join('\n').trim() || '(no output)';
      const prefixedCmd = `${engineBadge}${target.isPrimary ? command : `[${target.alias}] ${command}`}`;
      ctx.terminalLogs?.push({
        command: prefixedCmd,
        output: redactSecrets(combinedOutput).slice(0, 8000),
        exitCode,
      });
      return {
        label: `${engineBadge}Ran "${command.slice(0, 60)}" in ${target.alias} (exit ${exitCode})`,
        summary: {
          repo: target.alias,
          command,
          sandboxEngine,
          exitCode,
          stdout: stdout.slice(0, 3000),
          stderr: stderr.slice(0, 1500),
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
