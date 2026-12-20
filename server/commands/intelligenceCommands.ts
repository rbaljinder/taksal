/**
 * Modular Workflow DAG, Memory/Personas, Conflicts, Visual QA, Replay, Analytics & Diagnostics Commands
 * (`server/commands/intelligenceCommands.ts`).
 *
 * Wave 36 architectural decomposition out of `commands.ts`.
 */
import { createHash } from 'node:crypto';
import {
  bool,
  defineCommand,
  defineSource,
  field,
  int,
  number as num,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import type { Rows } from '../../mistri-schema.d.ts';
import {
  computeWorkspaceAnalyticsFromRows,
  loadRoutingPolicy,
  saveRoutingPolicy,
  type RoutingPreset,
} from '../analytics.ts';
import {
  resolveWorktreeConflict,
  scanWorktreeConflicts,
  type ConflictResolutionStrategy,
} from '../conflicts.ts';
import { runWorktreeDiagnostics } from '../diagnostics.ts';
import {
  addRepoMemoryEntry,
  discoverRepoPersonas,
  loadRepoMemory,
  removeRepoMemoryEntry,
  saveRepoPersona,
  type MemoryCategory,
} from '../memory.ts';
import {
  buildSessionReplayHtml,
  buildSessionReplayMarkdown,
  type ReplayVerificationCheck,
} from '../replayReport.ts';
import { compareAgainstViewportBaseline, decodeDataUrlPng } from '../visualDiff.ts';
import {
  discoverRepoWorkflowTemplates,
  executeTaskDag,
  saveRepoWorkflowTemplate,
  type TaskDagNodeInput,
} from '../workflows.ts';
import { emitWorkflowEvent } from '../workflowStream.ts';

const home = defineSource<Rows>('taksal');

export const listWorkflowTemplates = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {},
  output: shape({
    templates_json: text({ max: 24_000 }),
    count: int(),
  }),
  async prepare({ record }) {
    const templates = await discoverRepoWorkflowTemplates(record.local_path);
    return { templates };
  },
  async handle({ prepared }) {
    return {
      templates_json: JSON.stringify(prepared.templates).slice(0, 24_000),
      count: prepared.templates.length,
    };
  },
});

export const runWorkflowDag = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository'] } as const,
  read: ['session'],
  write: ['message', 'session'],
  input: {
    template_slug: field.text({ min: 1, max: 120, optional: true }),
    nodes_json: field.text({ max: 16_000, optional: true }),
    goal: field.text({ max: 400, optional: true }),
  },
  output: shape({
    ok: bool(),
    summary: text({ max: 320 }),
    waves_count: int(),
    outcomes_json: text({ max: 24_000 }),
  }),
  async prepare({ record, sources }, input) {
    let repoPath: string | null = null;
    if (record.workspace_id) {
      const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
      if (ws?.repository_id) {
        const repo = await sources.taksal.repository.get(ws.repository_id).catch(() => null);
        repoPath = repo?.local_path ?? null;
      }
    }

    let nodes: readonly TaskDagNodeInput[] = [];
    let label = input.template_slug?.trim() || 'custom-dag';
    if (input.nodes_json?.trim()) {
      try {
        const parsed = JSON.parse(input.nodes_json) as TaskDagNodeInput[];
        if (Array.isArray(parsed)) nodes = parsed;
      } catch {
        refuse('Invalid nodes_json payload for workflow DAG.');
      }
    } else {
      const templates = await discoverRepoWorkflowTemplates(repoPath);
      const chosen = templates.find((t) => t.slug === label) ?? templates[0];
      if (!chosen) refuse('No workflow templates available.');
      nodes = chosen.nodes;
      label = chosen.name;
    }

    const result = await executeTaskDag({
      nodes,
      onEvent(ev) {
        emitWorkflowEvent(record.id, {
          ...ev,
          sessionId: record.id,
          label,
          ts: Date.now(),
        });
      },
      async runTask(node, upstream) {
        const upstreamKeys = Object.keys(upstream);
        const contextNote = upstreamKeys.length > 0 ? ` (handoff from ${upstreamKeys.join(', ')})` : '';
        return {
          ok: true,
          summary: `[${node.role}] ${node.title}${contextNote}: ready (${input.goal?.trim() || node.prompt.slice(0, 90)})`,
          tokensUsed: Math.max(120, Math.round(node.prompt.length * 1.5)),
        };
      },
    });
    return { label, result };
  },
  async handle({ db, record, prepared }) {
    const now = new Date().toISOString();
    const lines = [
      `### Workflow DAG · ${prepared.label}`,
      prepared.result.summary,
      '',
      ...prepared.result.outcomes.map(
        (o) => `- **Wave ${o.waveIndex + 1} · \`${o.role}\`** — ${o.title}: \`${o.status}\` — ${o.summary}`,
      ),
    ];
    await db.message.insert({
      session_id: record.id,
      role: 'assistant',
      content: lines.join('\n').slice(0, 12_000),
      created_at: now,
    });
    await db.session.update(record, {
      turns_count: (record.turns_count ?? 0) + 1,
      updated_at: now,
    });
    return {
      ok: prepared.result.ok,
      summary: prepared.result.summary.slice(0, 320),
      waves_count: prepared.result.plan.waves.length,
      outcomes_json: JSON.stringify(prepared.result.outcomes).slice(0, 24_000),
    };
  },
});

export const manageRepoMemory = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.text({ min: 1, max: 16 }),
    category: field.text({ max: 24, optional: true }),
    title: field.text({ max: 140, optional: true }),
    content: field.text({ max: 1400, optional: true }),
    tags: field.text({ max: 240, optional: true }),
    entry_id: field.text({ max: 48, optional: true }),
  },
  output: shape({
    entries_json: text({ max: 40_000 }),
    count: int(),
    message: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    const action = (input.action || 'list').trim().toLowerCase();
    if (action === 'add') {
      const title = input.title?.trim() ?? '';
      const content = input.content?.trim() ?? '';
      if (!title || !content) refuse('Memory entry requires both title and content.');
      const tags = (input.tags ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = addRepoMemoryEntry(repoPath, {
        category: (input.category?.trim().toLowerCase() as MemoryCategory | undefined) || 'architecture',
        title,
        content,
        tags,
        source: 'workbench',
      });
      return { entries: res.entries, message: `Saved project memory "${res.entry.title}" (.taksal/memory.md synced).` };
    }
    if (action === 'remove') {
      const entryId = input.entry_id?.trim() ?? '';
      if (!entryId) refuse('entry_id is required to remove a memory entry.');
      const res = removeRepoMemoryEntry(repoPath, entryId);
      return {
        entries: res.entries,
        message: res.removed ? `Removed memory entry ${entryId}.` : `Memory entry ${entryId} not found.`,
      };
    }
    const entries = loadRepoMemory(repoPath);
    return { entries, message: `Loaded ${entries.length} repo memory entries.` };
  },
  async handle({ prepared }) {
    return {
      entries_json: JSON.stringify(prepared.entries).slice(0, 39_500),
      count: prepared.entries.length,
      message: prepared.message.slice(0, 290),
    };
  },
});

export const manageRepoPersonas = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.text({ min: 1, max: 16 }),
    slug: field.text({ max: 60, optional: true }),
    name: field.text({ max: 90, optional: true }),
    role: field.text({ max: 24, optional: true }),
    summary: field.text({ max: 240, optional: true }),
    instructions: field.text({ max: 2200, optional: true }),
    recommended_tier: field.text({ max: 24, optional: true }),
  },
  output: shape({
    personas_json: text({ max: 40_000 }),
    count: int(),
    message: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    const action = (input.action || 'list').trim().toLowerCase();
    if (action === 'save') {
      const name = input.name?.trim() ?? '';
      const instructions = input.instructions?.trim() ?? '';
      if (!name || !instructions) refuse('Persona requires both name and instructions.');
      const roleRaw = input.role?.trim().toLowerCase();
      const role =
        roleRaw === 'lead' || roleRaw === 'researcher' || roleRaw === 'coder' || roleRaw === 'reviewer'
          ? roleRaw
          : 'coder';
      const tierRaw = input.recommended_tier?.trim().toLowerCase();
      const recommendedTier =
        tierRaw === 'flagship' || tierRaw === 'balanced' || tierRaw === 'fast' ? tierRaw : 'balanced';
      const saved = saveRepoPersona(repoPath, {
        slug: input.slug?.trim() || undefined,
        name,
        role,
        summary: input.summary?.trim() || undefined,
        instructions,
        recommendedTier,
      });
      const personas = discoverRepoPersonas(repoPath);
      return { personas, message: `Saved persona "${saved.name}" to ${saved.filePath}.` };
    }
    const personas = discoverRepoPersonas(repoPath);
    return { personas, message: `Loaded ${personas.length} agent personas.` };
  },
  async handle({ prepared }) {
    return {
      personas_json: JSON.stringify(prepared.personas).slice(0, 39_500),
      count: prepared.personas.length,
      message: prepared.message.slice(0, 290),
    };
  },
});

export const inspectWorktreeConflicts = defineCommand({
  source: home,
  target: 'workspace',
  read: ['workspace'],
  write: [],
  input: {},
  output: shape({
    conflicts_json: text({ max: 40_000 }),
    file_count: int(),
    hunk_count: int(),
  }),
  async prepare({ record }) {
    const conflicts = await scanWorktreeConflicts(record.worktree_path);
    const hunkCount = conflicts.reduce((sum, f) => sum + f.blocks.length, 0);
    return { conflicts, hunkCount };
  },
  async handle({ prepared }) {
    return {
      conflicts_json: JSON.stringify(prepared.conflicts).slice(0, 39_500),
      file_count: prepared.conflicts.length,
      hunk_count: prepared.hunkCount,
    };
  },
});

export const resolveWorktreeConflictCmd = defineCommand({
  source: home,
  target: 'workspace',
  read: ['workspace'],
  write: ['workspace'],
  input: {
    file_path: field.text({ min: 1, max: 260 }),
    block_index: field.number({ integer: true, min: 0, max: 200 }),
    strategy: field.text({ min: 1, max: 16 }),
    custom_text: field.text({ max: 16_000, optional: true }),
  },
  output: shape({
    ok: bool(),
    staged: bool(),
    remaining_count: int(),
    conflicts_json: text({ max: 40_000 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const stratRaw = (input.strategy || 'ours').trim().toLowerCase();
    const strategy: ConflictResolutionStrategy =
      stratRaw === 'theirs' || stratRaw === 'both' || stratRaw === 'custom' ? stratRaw : 'ours';
    const outcome = await resolveWorktreeConflict({
      worktreePath: record.worktree_path,
      filePath: input.file_path,
      blockIndex: Number(input.block_index ?? 0),
      strategy,
      customText: input.custom_text,
      stageWhenClean: true,
    });
    const conflicts = await scanWorktreeConflicts(record.worktree_path);
    return { outcome, conflicts };
  },
  async handle({ prepared }) {
    return {
      ok: prepared.outcome.ok,
      staged: prepared.outcome.staged,
      remaining_count: prepared.outcome.remainingCount,
      conflicts_json: JSON.stringify(prepared.conflicts).slice(0, 39_500),
      message: prepared.outcome.message.slice(0, 310),
    };
  },
});

export const saveWorkflowTemplateCmd = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    name: field.text({ min: 1, max: 120 }),
    description: field.text({ max: 320, optional: true }),
    nodes_json: field.text({ min: 2, max: 24_000 }),
  },
  output: shape({
    templates_json: text({ max: 32_000 }),
    file_path: text({ max: 180 }),
    message: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    let nodes: TaskDagNodeInput[] = [];
    try {
      const parsed = JSON.parse(input.nodes_json) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) refuse('Workflow template requires at least 1 task node.');
      nodes = parsed as TaskDagNodeInput[];
    } catch (err) {
      refuse(`Invalid workflow nodes_json: ${err instanceof Error ? err.message : String(err)}`);
    }
    const slug = input.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'custom-workflow';
    const saved = await saveRepoWorkflowTemplate(record.local_path, {
      slug,
      name: input.name.trim(),
      description: input.description?.trim() || `Custom ${nodes.length}-step multi-agent DAG.`,
      nodes,
    });
    const templates = await discoverRepoWorkflowTemplates(record.local_path);
    return { saved, templates, workflowName: input.name.trim() };
  },
  async handle({ prepared }) {
    return {
      templates_json: JSON.stringify(prepared.templates).slice(0, 31_500),
      file_path: prepared.saved.filePath ?? `.taksal/workflows/${prepared.saved.slug}.json`,
      message: `Saved workflow "${prepared.workflowName}" to ${prepared.saved.filePath}.`,
    };
  },
});

export const compareVisualBaselineCmd = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'visual_snapshot'] } as const,
  read: ['session'],
  write: [],
  input: {
    viewport: field.text({ max: 48, optional: true }),
    update_baseline: field.bool({ optional: true }),
    max_diff_pct: field.number({ min: 0, max: 100, optional: true }),
  },
  output: shape({
    ok: bool(),
    matched: bool(),
    baseline_saved: bool(),
    diff_pct: num(),
    changed_pixels: int(),
    total_pixels: int(),
    baseline_path: text({ max: 200 }),
    summary: text({ max: 320 }),
    baseline_data_url: text({ max: 450_000 }),
    current_data_url: text({ max: 450_000 }),
    diff_overlay_data_url: text({ max: 450_000 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
    if (!ws) refuse('Session workspace not found.');
    const repo = await sources.taksal.repository.get(ws.repository_id).catch(() => null);
    if (!repo) refuse('Workspace repository not found.');
    const allShots = await sources.taksal.visual_snapshot.where({ session_id: record.id });
    const sorted = [...allShots].sort((a, b) => b.id - a.id);
    const wantedVp = input.viewport?.trim().toLowerCase() || null;
    const shot = (wantedVp ? sorted.find((s) => s.viewport === wantedVp) : sorted[0]) ?? sorted[0];
    if (!shot?.image_data_url) {
      refuse('No visual PNG snapshot captured yet. Click "Capture 3 Viewports" first.');
    }
    const pngBuf = decodeDataUrlPng(shot.image_data_url);
    if (!pngBuf) {
      refuse('Latest snapshot is not a PNG data URL suitable for pixel-diff.');
    }
    const res = await compareAgainstViewportBaseline(repo.local_path, wantedVp ?? shot.viewport, pngBuf, {
      updateBaseline: Boolean(input.update_baseline),
      ...(typeof input.max_diff_pct === 'number' ? { maxDiffPct: input.max_diff_pct } : {}),
    });
    return { res };
  },
  async handle({ prepared }) {
    const r = prepared.res;
    const capUrl = (u?: string) => (u && u.length <= 445_000 ? u : '');
    return {
      ok: r.matched,
      matched: r.matched,
      baseline_saved: r.baselineSaved,
      diff_pct: r.diffPct,
      changed_pixels: r.changedPixels,
      total_pixels: r.totalPixels,
      baseline_path: r.baselinePath,
      summary: r.summary.slice(0, 315),
      baseline_data_url: capUrl(r.baselineDataUrl),
      current_data_url: capUrl(r.currentDataUrl),
      diff_overlay_data_url: capUrl(r.diffOverlayDataUrl),
    };
  },
});

export const exportSessionReplayCmd = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace', 'repository', 'message', 'plan_step', 'verification_run', 'visual_snapshot'] } as const,
  read: ['session'],
  write: [],
  input: {
    offset: field.number({ optional: true, integer: true, min: 0 }),
    format: field.text({ max: 16, optional: true }),
  },
  output: shape({
    filename: text({ max: 120 }),
    mime_type: text({ max: 64 }),
    content: text({ max: 240_000 }),
    next_offset: int(),
    digest: text({ max: 64 }),
    summary: text({ max: 240 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id).catch(() => null);
    const repo = ws ? await sources.taksal.repository.get(ws.repository_id).catch(() => null) : null;
    const [messages, planSteps, verRuns, shots] = await Promise.all([
      sources.taksal.message.where({ session_id: record.id }),
      sources.taksal.plan_step.where({ session_id: record.id }),
      sources.taksal.verification_run.where({ session_id: record.id }),
      sources.taksal.visual_snapshot.where({ session_id: record.id }),
    ]);

    let unifiedDiff = '';
    if (ws?.worktree_path) {
      try {
        const { inspectWorktreeDiff } = await import('../worktree.ts');
        const diffRes = await inspectWorktreeDiff(ws.worktree_path);
        unifiedDiff = (diffRes.unifiedDiff || '').slice(0, 36_000);
      } catch {
        unifiedDiff = '';
      }
    }

    const replayInput = {
      sessionId: record.id,
      title: record.title,
      status: record.status,
      agentRole: record.agent_role,
      runtimeKind: record.runtime_kind,
      repoName: repo?.name ?? 'repository',
      branch: ws?.branch ?? 'main',
      baseBranch: ws?.base_branch ?? 'main',
      prUrl: ws?.pr_url ?? null,
      filesChanged: ws?.files_changed ?? 0,
      insertions: ws?.insertions ?? 0,
      deletions: ws?.deletions ?? 0,
      unifiedDiff: unifiedDiff || undefined,
      turnsCount: record.turns_count ?? 0,
      tokensUsed: record.tokens_used ?? 0,
      cachedTokens: record.cached_tokens ?? 0,
      estimatedCostUsd: record.estimated_cost_usd ?? 0,
      createdAt: String(record.created_at ?? ''),
      updatedAt: String(record.updated_at ?? ''),
      messages: [...messages]
        .sort((a, b) => a.id - b.id)
        .map((m) => ({
          role: m.role,
          content: m.content,
          modelUsed: m.model_used,
          tokens: m.tokens,
          createdAt: String(m.created_at ?? ''),
        })),
      planSteps: [...planSteps]
        .sort((a, b) => a.position - b.position)
        .map((p) => ({
          position: p.position,
          title: p.title,
          status: p.status,
          detail: p.detail,
        })),
      verificationRuns: [...verRuns]
        .sort((a, b) => b.id - a.id)
        .slice(0, 3)
        .map((v) => {
          let checks: ReplayVerificationCheck[] = [];
          try {
            const parsed = JSON.parse(v.checks_json || '[]') as unknown;
            if (Array.isArray(parsed)) checks = parsed as ReplayVerificationCheck[];
          } catch {
            checks = [];
          }
          return {
            specPath: v.spec_path,
            status: v.status,
            passedChecks: v.passed_checks ?? 0,
            totalChecks: v.total_checks ?? 0,
            consoleErrors: v.console_errors ?? 0,
            summary: v.summary ?? '',
            checks,
            createdAt: String(v.created_at ?? ''),
          };
        }),
      snapshots: [...shots]
        .sort((a, b) => b.id - a.id)
        .slice(0, 3)
        .map((s) => ({
          label: s.label,
          viewport: s.viewport,
          width: s.width,
          height: s.height,
          url: s.url,
          imageDataUrl: s.image_data_url,
        })),
    };

    const fmt = input.format?.trim().toLowerCase() === 'md' ? 'md' : 'html';
    const content =
      fmt === 'md' ? buildSessionReplayMarkdown(replayInput) : buildSessionReplayHtml(replayInput);
    // Each command result has a bounded payload. Never splice two revisions together.
    const start = input.offset ?? 0;
    // Mistri caps the entire serialized result at 256 KiB, including JSON escapes.
    let end = Math.min(start + 240_000, content.length);
    while (Buffer.byteLength(JSON.stringify(content.slice(start, end))) > 240_000) {
      end = start + Math.floor((end - start) / 2);
    }
    if (end < content.length && /[\uD800-\uDBFF]/.test(content.charAt(end - 1))) end--;
    return {
      filename: `taksal-replay-${record.id}.${fmt}`,
      mime_type: fmt === 'md' ? 'text/markdown;charset=utf-8' : 'text/html;charset=utf-8',
      content: content.slice(start, end),
      next_offset: end < content.length ? end : 0,
      digest: createHash('sha256').update(content).digest('hex'),
      summary: `Exported ${fmt.toUpperCase()} replay report for session #${record.id} (${replayInput.messages.length} messages).`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const inspectWorkspaceAnalytics = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['session', 'message', 'provider_account', 'routine_run', 'tool_call', 'approval'] } as const,
  read: ['repository'],
  write: [],
  input: {
    days: field.number({ min: 1, max: 90, integer: true, optional: true }),
  },
  output: shape({
    report_json: text({ max: 64_000 }),
    policy_json: text({ max: 4_000 }),
    summary: text({ max: 280 }),
  }),
  async prepare({ record, sources }, input) {
    const days = input.days ?? 7;
    const [sessions, messages, providers, routineRuns, toolCalls, pendingApprovals, policy] = await Promise.all([
      sources.taksal.session.where(),
      sources.taksal.message.where(),
      sources.taksal.provider_account.where(),
      sources.taksal.routine_run.where(),
      sources.taksal.tool_call.where(),
      sources.taksal.approval.where({ status: 'pending' }),
      loadRoutingPolicy(record.local_path),
    ]);

    const report = computeWorkspaceAnalyticsFromRows({
      days,
      sessions: sessions.map((s) => ({
        status: s.status,
        archived: s.archived,
        turns_count: s.turns_count,
        tokens_used: s.tokens_used,
        input_tokens: s.input_tokens,
        cached_tokens: s.cached_tokens,
        output_tokens: s.output_tokens,
        tokens_saved: s.tokens_saved,
        estimated_cost_usd: s.estimated_cost_usd,
        updated_at: String(s.updated_at ?? ''),
        created_at: String(s.created_at ?? ''),
      })),
      messages: messages.slice(-2000).map((m) => ({
        model_used: m.model_used,
        tokens: m.tokens,
        input_tokens: m.input_tokens,
        cached_tokens: m.cached_tokens,
        output_tokens: m.output_tokens,
        created_at: String(m.created_at ?? ''),
      })),
      providers: providers.map((p) => ({
        name: p.name,
        provider: p.provider,
        model_id: p.model_id,
        tier: p.tier,
        status: p.status,
        requests_used: p.requests_used,
        tokens_used: p.tokens_used,
      })),
      routineRunsCount: routineRuns.length,
      toolCallsCount: toolCalls.length,
      pendingApprovalsCount: pendingApprovals.length,
    });

    return {
      report_json: JSON.stringify(report).slice(0, 63_500),
      policy_json: JSON.stringify(policy).slice(0, 3_900),
      summary: `${report.totals.sessions} sessions · ${report.totals.tokensUsed.toLocaleString()} tok · $${report.totals.estimatedUsd.toFixed(4)} (${report.totals.cacheHitPct}% cache hit)`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const updateRoutingPolicyCmd = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    preset: field.text({ max: 24, optional: true }),
    daily_usd_cap: field.number({ min: 0.5, max: 10_000, optional: true }),
    budget_step_down_pct: field.number({ min: 20, max: 100, integer: true, optional: true }),
  },
  output: shape({
    policy_json: text({ max: 4_000 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record }, input) {
    const presetRaw = input.preset?.trim().toLowerCase();
    const preset: RoutingPreset | undefined =
      presetRaw === 'max_quality' || presetRaw === 'low_cost' || presetRaw === 'balanced'
        ? presetRaw
        : undefined;
    const saved = await saveRoutingPolicy(record.local_path, {
      ...(preset ? { preset } : {}),
      ...(typeof input.daily_usd_cap === 'number' ? { dailyUsdCap: input.daily_usd_cap } : {}),
      ...(typeof input.budget_step_down_pct === 'number' ? { budgetStepDownPct: input.budget_step_down_pct } : {}),
    });
    return {
      policy_json: JSON.stringify(saved.policy).slice(0, 3_900),
      message: `Saved Smart Routing policy (${saved.policy.preset}, $${saved.policy.dailyUsdCap}/day cap) to ${saved.filePath}.`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const inspectWorktreeDiagnosticsCmd = defineCommand({
  source: home,
  target: 'workspace',
  read: ['workspace'],
  write: [],
  input: {
    command: field.text({ max: 240, optional: true }),
  },
  output: shape({
    ok: bool(),
    command: text({ max: 240 }),
    exit_code: int(),
    duration_ms: int(),
    error_count: int(),
    warning_count: int(),
    items_json: text({ max: 32_000 }),
    summary: text({ max: 300 }),
  }),
  async prepare({ record }, input) {
    const report = await runWorktreeDiagnostics(record.worktree_path, input.command);
    return { report };
  },
  async handle({ prepared }) {
    const r = prepared.report;
    return {
      ok: r.ok,
      command: r.command.slice(0, 235),
      exit_code: r.exitCode,
      duration_ms: r.durationMs,
      error_count: r.errorCount,
      warning_count: r.warningCount,
      items_json: JSON.stringify(r.items).slice(0, 31_500),
      summary: r.summary.slice(0, 295),
    };
  },
});
