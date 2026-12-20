/**
 * Pure Derived Selectors for the Taksal Workbench (`pages/workbench/workbenchDerivedSelectors.ts`).
 *
 * Extracted in Wave 117 from `pages/workbench.page.tsx` so session-workspace attachments,
 * token context budgets, merged live streaming threads, unified sidebar tree grouping,
 * and composer `@` mention candidates stay pure, readable, and independently testable.
 */
import { mergeStreamingTurn, type AgentThreadMessage } from '@mistriwork/agent-ui';
import { shortRepoLabel } from '../workbenchHelpers.ts';
import type { ComposerMentionCandidate } from './ComposerDock.tsx';
import type { ContextBudgetView, DiscoveredSkillEntry } from './ContextSkillsModal.tsx';
import type { AttachedWorkspaceItem, GithubPrUiState, MultiRepoFilePatch } from './uiPrimitives.tsx';

export interface SelectorSessionRow {
  readonly id: number;
  readonly workspace_id: number;
  readonly parent_session_id?: number | null;
  readonly title: string;
  readonly status: string;
  readonly agent_role: string;
  readonly race_group?: string | null;
  readonly model_override?: string | null;
  readonly pinned?: boolean | number | null;
  readonly archived?: boolean | number | null;
  readonly updated_at?: string | null;
}

export interface SelectorWorkspaceRow {
  readonly id: number;
  readonly repository_id: number;
  readonly name: string;
  readonly worktree_path?: string | null;
  readonly branch: string;
  readonly base_branch: string;
  readonly status: string;
  readonly files_changed?: number | null;
  readonly insertions?: number | null;
  readonly deletions?: number | null;
  readonly diff_summary?: string | null;
  readonly pr_url?: string | null;
}

export interface SelectorSessionWorkspaceRow {
  readonly session_id: number;
  readonly workspace_id: number;
  readonly alias: string;
  readonly role: string;
  readonly added_by: string;
}

export interface SelectorRepoRow {
  readonly id: number;
  readonly name: string;
  readonly slug: string;
}

export interface SelectorContextItemRow {
  readonly kind: string;
  readonly ref: string;
  readonly enabled: boolean | number | null;
  readonly tokens_est?: number | null;
}

export interface SelectorMessageRow {
  readonly id: number;
  readonly role: string;
  readonly content: string;
  readonly reasoning?: string | null;
  readonly model_used?: string | null;
  readonly tool_name?: string | null;
  readonly created_at?: string | null;
}

export function buildAttachedBySession<
  TSession extends SelectorSessionRow,
  TWorkspace extends SelectorWorkspaceRow,
  TSw extends SelectorSessionWorkspaceRow,
  TRepo extends SelectorRepoRow,
>(
  sessionList: readonly TSession[],
  swList: readonly TSw[],
  workspaceById: ReadonlyMap<number, TWorkspace>,
  repoById: ReadonlyMap<number, TRepo>,
): Map<number, AttachedWorkspaceItem[]> {
  const map = new Map<number, AttachedWorkspaceItem[]>();
  for (const s of sessionList) {
    const items: AttachedWorkspaceItem[] = [];
    const seen = new Set<number>();
    const bindings = swList.filter((b) => b.session_id === s.id);
    const primaryWs = workspaceById.get(s.workspace_id);
    if (primaryWs) {
      const primaryRepo = repoById.get(primaryWs.repository_id);
      const primaryBinding = bindings.find((b) => b.workspace_id === primaryWs.id);
      const alias = primaryBinding?.alias ?? primaryRepo?.slug ?? primaryWs.name;
      items.push({
        workspaceId: primaryWs.id,
        repositoryId: primaryWs.repository_id,
        alias,
        shortLabel: shortRepoLabel(alias),
        role: 'primary',
        addedBy: primaryBinding?.added_by ?? 'auto',
        name: primaryWs.name,
        folderName: primaryRepo?.name ?? primaryWs.name,
        path: primaryWs.worktree_path ?? undefined,
        branch: primaryWs.branch,
        baseBranch: primaryWs.base_branch,
        status: primaryWs.status,
        filesChanged: primaryWs.files_changed ?? 0,
        insertions: primaryWs.insertions ?? 0,
        deletions: primaryWs.deletions ?? 0,
        diffSummary: primaryWs.diff_summary ?? null,
        prUrl: primaryWs.pr_url ?? null,
      });
      seen.add(primaryWs.id);
    }
    for (const b of bindings) {
      if (seen.has(b.workspace_id)) continue;
      const w = workspaceById.get(b.workspace_id);
      if (!w || w.status === 'archived') continue;
      items.push({
        workspaceId: w.id,
        repositoryId: w.repository_id,
        alias: b.alias,
        shortLabel: shortRepoLabel(b.alias),
        role: b.role === 'primary' ? 'primary' : 'secondary',
        addedBy: b.added_by,
        name: w.name,
        branch: w.branch,
        baseBranch: w.base_branch,
        status: w.status,
        filesChanged: w.files_changed ?? 0,
        insertions: w.insertions ?? 0,
        deletions: w.deletions ?? 0,
        diffSummary: w.diff_summary ?? null,
        prUrl: w.pr_url ?? null,
      });
      seen.add(w.id);
    }
    map.set(s.id, items);
  }
  return map;
}

export function buildContextBudgetView(
  modelOverride: string | null | undefined,
  sessionContextList: readonly SelectorContextItemRow[],
  discoveredSkills: readonly DiscoveredSkillEntry[],
  messageList: readonly SelectorMessageRow[],
): ContextBudgetView {
  const model = (modelOverride ?? 'claude-sonnet-4-6').toLowerCase();
  const limitTokens =
    model.includes('gemini-2.5') || model.includes('gemini-3') ? 1_000_000 : model.includes('gpt-4') ? 128_000 : 200_000;
  const systemTokens = 850;
  const disabledSkills = new Set(
    sessionContextList.filter((c) => c.kind === 'skill' && !c.enabled).map((c) => c.ref.toLowerCase()),
  );
  const activeSkills = discoveredSkills.filter((s) => !disabledSkills.has(s.id.toLowerCase()));
  const skillsTokens = activeSkills.reduce((sum, s) => sum + s.tokensEst, 0);
  let pinnedFilesTokens = 0;
  let compactedTokens = 0;
  for (const item of sessionContextList) {
    if (!item.enabled) continue;
    if (item.kind === 'compaction') compactedTokens += item.tokens_est ?? 0;
    else if (item.kind === 'file' || item.kind === 'spec' || item.kind === 'note') {
      pinnedFilesTokens += item.tokens_est ?? 120;
    }
  }
  const activeMsgs = compactedTokens > 0 ? messageList.slice(-4) : messageList;
  const historyTokens = activeMsgs.reduce(
    (sum, m) => sum + Math.ceil(((m.content?.length ?? 0) + (m.reasoning?.length ?? 0)) / 4),
    0,
  );
  const totalTokens = systemTokens + skillsTokens + pinnedFilesTokens + historyTokens + compactedTokens;
  const utilizationPct = Math.min(100, Math.round((totalTokens / Math.max(1, limitTokens)) * 1000) / 10);
  const status: ContextBudgetView['status'] = utilizationPct >= 80 ? 'critical' : utilizationPct >= 55 ? 'warn' : 'healthy';
  return {
    limitTokens,
    systemTokens,
    skillsTokens,
    pinnedFilesTokens,
    historyTokens,
    compactedTokens,
    totalTokens,
    utilizationPct,
    status,
  };
}

export function buildPersistedThreadMessages(
  messageList: readonly SelectorMessageRow[],
  primaryModelOverride: string | null | undefined,
  showInlineTools: boolean,
): AgentThreadMessage[] {
  const primaryModel = primaryModelOverride || 'claude-sonnet-4-6';
  return messageList.map((m) => {
    const isUserOrSteer = m.role === 'user' || m.role === 'steer';
    const role: AgentThreadMessage['role'] =
      m.role === 'steer' ? 'steer' : m.role === 'user' ? 'user' : m.role === 'system' ? 'system' : 'assistant';
    const showModel = !isUserOrSteer && Boolean(m.model_used) && m.model_used !== primaryModel;
    let timestamp: string | undefined;
    if (m.created_at) {
      const d = new Date(String(m.created_at));
      if (!Number.isNaN(d.getTime())) {
        timestamp = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    }
    return {
      id: String(m.id),
      role,
      content: m.content,
      reasoning: !isUserOrSteer && m.reasoning ? m.reasoning : undefined,
      model: showModel ? m.model_used || undefined : undefined,
      timestamp,
      toolCalls:
        showInlineTools && !isUserOrSteer && m.tool_name
          ? m.tool_name
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)
              .map((tool, tIdx) => ({
                id: `${m.id}-t-${tIdx}`,
                name: tool,
                status: 'completed' as const,
              }))
          : undefined,
    };
  });
}

export function mergeThreadMessagesWithLiveStream(
  persistedThreadMessages: readonly AgentThreadMessage[],
  optimisticTurn: { readonly sessionId: number; readonly prompt: string } | null,
  stream: Parameters<typeof mergeStreamingTurn>[1] & {
    readonly turnStatus?: string;
    readonly status?: string;
    readonly text?: string;
    readonly reasoning?: string;
    readonly toolCalls: readonly unknown[];
  },
  activeSession: { readonly id: number; readonly status: string; readonly model_override?: string | null } | undefined,
): AgentThreadMessage[] {
  const hasOptimistic = Boolean(optimisticTurn && activeSession && optimisticTurn.sessionId === activeSession.id);
  const baseMessages: AgentThreadMessage[] = hasOptimistic
    ? [
        ...persistedThreadMessages,
        {
          id: `optimistic-user-${optimisticTurn!.sessionId}`,
          role: 'user' as const,
          content: optimisticTurn!.prompt,
        },
      ]
    : [...persistedThreadMessages];
  const hasLiveTurn =
    activeSession?.status === 'running' ||
    stream.turnStatus === 'streaming' ||
    (stream.status === 'streaming' &&
      (Boolean(stream.text) || Boolean(stream.reasoning) || stream.toolCalls.length > 0));
  if (!hasLiveTurn) {
    if (hasOptimistic) {
      return [
        ...baseMessages,
        {
          id: `optimistic-assistant-${optimisticTurn!.sessionId}`,
          role: 'assistant' as const,
          content: '',
          streaming: true,
        },
      ];
    }
    return baseMessages;
  }
  const merged = mergeStreamingTurn(baseMessages, stream, {
    id: activeSession ? `stream-${activeSession.id}` : 'stream',
    model: activeSession?.model_override || undefined,
  });
  const last = merged[merged.length - 1];
  if (last && last.role === 'assistant') {
    return [...merged.slice(0, -1), { ...last, streaming: true }];
  }
  return [
    ...merged,
    {
      id: activeSession ? `stream-${activeSession.id}` : 'stream',
      role: 'assistant' as const,
      content: '',
      streaming: true,
    },
  ];
}

export function filterMatchedSessions<
  TSession extends SelectorSessionRow,
  TWorkspace extends SelectorWorkspaceRow,
>(
  sessionList: readonly TSession[],
  sidebarQuery: string,
  attachedBySession: ReadonlyMap<number, readonly AttachedWorkspaceItem[]>,
  selectedProjectId: number | 'all',
  workspaceById: ReadonlyMap<number, TWorkspace>,
  sessionLabel: (s: TSession) => string,
): TSession[] {
  const q = sidebarQuery.trim().toLowerCase();

  const matches = (s: TSession): boolean => {
    if (selectedProjectId !== 'all') {
      const attached = attachedBySession.get(s.id) ?? [];
      const matchesRepo = attached.some((a) => {
        const ws = workspaceById.get(a.workspaceId);
        return ws?.repository_id === selectedProjectId;
      });
      if (!matchesRepo) return false;
    }
    if (!q) return true;
    const attached = attachedBySession.get(s.id) ?? [];
    const repoText = attached.map((a) => `${a.alias} ${a.branch}`).join(' ').toLowerCase();
    return (
      sessionLabel(s).toLowerCase().includes(q) ||
      Boolean(workspaceById.get(s.workspace_id)?.worktree_path?.toLowerCase().includes(q)) ||
      s.agent_role.toLowerCase().includes(q) ||
      (s.race_group ?? '').toLowerCase().includes(q) ||
      (s.model_override ?? '').toLowerCase().includes(q) ||
      repoText.includes(q)
    );
  };

  const matchedIds = new Set(sessionList.filter(matches).map((s) => s.id));
  for (const s of sessionList) {
    if (matchedIds.has(s.id) && s.parent_session_id) {
      matchedIds.add(s.parent_session_id);
    }
  }

  return sessionList
    .filter((s) => matchedIds.has(s.id))
    .sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      const statusScore = (st: string) => (st === 'awaiting_approval' ? 3 : st === 'running' ? 2 : 1);
      const sDiff = statusScore(b.status) - statusScore(a.status);
      if (sDiff !== 0) return sDiff;
      return String(b.updated_at).localeCompare(String(a.updated_at));
    });
}

export function buildSidebarTree<TSession extends SelectorSessionRow>(matchedSessions: readonly TSession[]) {
  const visibleIds = new Set(matchedSessions.map((s) => s.id));
  const childrenByParent = new Map<number, TSession[]>();
  const roots: TSession[] = [];

  for (const s of matchedSessions) {
    if (s.parent_session_id && visibleIds.has(s.parent_session_id)) {
      const arr = childrenByParent.get(s.parent_session_id) ?? [];
      arr.push(s);
      childrenByParent.set(s.parent_session_id, arr);
    } else {
      roots.push(s);
    }
  }

  const activeRoots = roots.filter((s) => !s.archived);
  const archivedRoots = roots.filter((s) => Boolean(s.archived));
  const pinnedRoots = activeRoots.filter((s) => Boolean(s.pinned));
  const unpinnedRoots = activeRoots.filter((s) => !s.pinned);

  const raceBuckets = new Map<string, TSession[]>();
  for (const s of unpinnedRoots) {
    if (s.race_group) {
      const arr = raceBuckets.get(s.race_group) ?? [];
      arr.push(s);
      raceBuckets.set(s.race_group, arr);
    }
  }
  const groupedRaceNames = new Set(
    Array.from(raceBuckets.entries())
      .filter(([, arr]) => arr.length >= 2)
      .map(([name]) => name),
  );
  const raceGroups = Array.from(groupedRaceNames).map((name) => ({
    name,
    sessions: raceBuckets.get(name) ?? [],
  }));
  const regularRoots = unpinnedRoots.filter((s) => !s.race_group || !groupedRaceNames.has(s.race_group));

  return {
    pinnedRoots,
    regularRoots,
    raceGroups,
    archivedRoots,
    childrenByParent,
    totalCount: matchedSessions.length,
  };
}

export function buildComposerMentionCandidates(args: {
  readonly multiRepoFilePatches: readonly MultiRepoFilePatch[];
  readonly focusedPrState: GithubPrUiState | undefined;
  readonly latestVerification: {
    readonly status: string;
    readonly passed_checks?: number | null;
    readonly total_checks?: number | null;
  } | null;
  readonly sessionProcessList: readonly {
    readonly id: number;
    readonly name: string;
    readonly status: string;
    readonly port?: number | null;
  }[];
  readonly focusedWorkspaceId: number | undefined;
  readonly workspaceFilesCache: Readonly<Record<number, readonly string[]>>;
  readonly discoveredSkills: readonly DiscoveredSkillEntry[];
}): ComposerMentionCandidate[] {
  const {
    multiRepoFilePatches,
    focusedPrState,
    latestVerification,
    sessionProcessList,
    focusedWorkspaceId,
    workspaceFilesCache,
    discoveredSkills,
  } = args;
  const out: ComposerMentionCandidate[] = [
    {
      id: 'm-codebase',
      kind: 'codebase',
      token: '@codebase',
      label: 'Semantic Codebase',
      detail: 'BM25 + import-graph auto-pack top relevant files for this prompt',
    },
    {
      id: 'm-spec',
      kind: 'spec',
      token: '@spec',
      label: 'Living Shared Spec',
      detail: '.taksal/spec.md goal, shared contracts & open acceptance checks',
    },
    {
      id: 'm-diff',
      kind: 'diff',
      token: '@diff',
      label: 'Active Diff',
      detail: `${multiRepoFilePatches.length} modified file(s) across attached worktrees`,
    },
    {
      id: 'm-pr',
      kind: 'pr',
      token: '@pr',
      label: 'Active PR & CI',
      detail: focusedPrState ? `PR #${focusedPrState.prNumber ?? ''} (${focusedPrState.ciOverall})` : 'Current branch PR tracking',
    },
    {
      id: 'm-verify',
      kind: 'verify',
      token: '@verify',
      label: 'Latest Verification',
      detail: latestVerification
        ? `${latestVerification.status} (${latestVerification.passed_checks ?? 0}/${latestVerification.total_checks ?? 0})`
        : 'SPEC.md checks',
    },
  ];
  for (const p of sessionProcessList.slice(0, 4)) {
    out.push({
      id: `m-proc-${p.id}`,
      kind: 'process',
      token: `@process:${p.name}`,
      label: p.name,
      detail: `${p.status}${p.port ? ` :${p.port}` : ''} · attach log tail`,
      ref: String(p.id),
    });
  }
  const seenFiles = new Set<string>();
  for (const fp of multiRepoFilePatches.slice(0, 12)) {
    if (seenFiles.has(fp.path)) continue;
    seenFiles.add(fp.path);
    out.push({
      id: `m-file-${fp.key}`,
      kind: 'file',
      token: `@file:${fp.path}`,
      label: fp.path,
      detail: `${fp.repoAlias} (+${fp.additions}/-${fp.deletions})`,
      ref: fp.path,
    });
  }
  for (const cachedPath of (focusedWorkspaceId ? workspaceFilesCache[focusedWorkspaceId] ?? [] : []).slice(0, 18)) {
    if (seenFiles.has(cachedPath)) continue;
    seenFiles.add(cachedPath);
    out.push({
      id: `m-cfile-${cachedPath}`,
      kind: 'file',
      token: `@file:${cachedPath}`,
      label: cachedPath,
      detail: 'Pin live worktree file into context',
      ref: cachedPath,
    });
  }
  for (const sk of discoveredSkills.slice(0, 6)) {
    out.push({
      id: `m-skill-${sk.id}`,
      kind: 'skill',
      token: `@skill:${sk.id}`,
      label: sk.name,
      detail: sk.description.slice(0, 80),
      ref: sk.id,
    });
  }
  return out;
}

import { streamStateToToolCalls, type ModelOption, type RaceCandidate, type ToolCallRecord } from '@mistriwork/agent-ui';
import { providerCheck } from '../../shared/providerRuntime.ts';
import {
  extractPatchFromDiffSummary,
  splitUnifiedPatchByFile,
} from '../workbenchHelpers.ts';
import { computeFileOverlaps, extractChangedPathsFromPatch } from './dailyWorkflowHelpers.ts';
import type { DiscoveredPluginEntry } from './ContextSkillsModal.tsx';
import type { EnvironmentDoctorViewReport } from './EnvironmentDoctorModal.tsx';

export const DEFAULT_DISCOVERED_PLUGINS: readonly DiscoveredPluginEntry[] = [
  { id: 'pierre-diffs', name: 'Pierre Diffs + Code Editor', kind: 'builtin', description: 'Zero-flash Shiki syntax diffs, inline review comments, and full file viewer/editor.', transport: 'native', status: 'ready' },
  { id: 'acp-bridge', name: 'ACP v1 External Agent Bridge', kind: 'builtin', description: 'Claude Code, OpenAI Codex, and Gemini CLI workers sharing one PermissionBroker.', transport: 'stdio', status: 'ready' },
  { id: 'preview-verify', name: 'Built-In Preview & SPEC Verifier', kind: 'builtin', description: 'Live iframe preview, Desktop/Tablet/Mobile visual matrix, and SPEC.md verification runner.', transport: 'native', status: 'ready' },
  { id: 'process-docker', name: 'Session Processes & Docker', kind: 'builtin', description: 'Deterministic per-worktree port allocation, isolated Compose projects, and process-tree cleanup.', transport: 'native', status: 'ready' },
  { id: 'github-pr', name: 'GitHub PR & CI Sync', kind: 'builtin', description: 'Branch push, linked multi-repo PRs, CI status checks, and failing job log inspection.', transport: 'native', status: 'ready' },
  { id: 'taksal-self-mcp', name: 'Taksal Self-MCP Control Plane', kind: 'mcp', description: 'Control Taksal from Taksal (and Claude Code / Cursor / Codex / Gemini CLI) via Streamable HTTP (/api/apps/taksal/v1/$mcp) or stdio (`npx taksal mcp`).', transport: 'mcp', status: 'ready' },
];

export function buildMultiRepoFilePatches(
  scopedWorkspacesForDiff: readonly AttachedWorkspaceItem[],
  scopedDiffOverride: { readonly workspaceId: number; readonly patch: string } | null | undefined,
  diffScope: 'working' | 'staged' | 'branch_base',
): MultiRepoFilePatch[] {
  const out: MultiRepoFilePatch[] = [];
  for (const item of scopedWorkspacesForDiff) {
    const raw =
      scopedDiffOverride && scopedDiffOverride.workspaceId === item.workspaceId && diffScope !== 'working'
        ? scopedDiffOverride.patch
        : extractPatchFromDiffSummary(item.diffSummary);
    const sliced = splitUnifiedPatchByFile(raw);
    for (const f of sliced) {
      out.push({
        ...f,
        workspaceId: item.workspaceId,
        repoAlias: item.alias,
        shortRepo: item.shortLabel,
        key: `${item.workspaceId}:${f.path}`,
      });
    }
  }
  return out;
}

export function buildTotalDiffStats(scopedWorkspacesForDiff: readonly AttachedWorkspaceItem[]) {
  let files = 0;
  let insertions = 0;
  let deletions = 0;
  for (const item of scopedWorkspacesForDiff) {
    files += item.filesChanged;
    insertions += item.insertions;
    deletions += item.deletions;
  }
  return { files, insertions, deletions };
}

export function buildFileOverlapsByKey<
  TSession extends SelectorSessionRow,
  TWorkspace extends SelectorWorkspaceRow,
>(
  activeSessionId: number | undefined,
  sessionList: readonly TSession[],
  attachedBySession: ReadonlyMap<number, readonly AttachedWorkspaceItem[]>,
  workspaceById: ReadonlyMap<number, TWorkspace>,
  multiRepoFilePatches: readonly MultiRepoFilePatch[],
): Record<
  string,
  { otherSessions: readonly { sessionId: number; sessionTitle: string; sessionStatus: string; workspaceId: number; branch: string }[] }
> {
  if (!activeSessionId) return {};
  const inputs: {
    sessionId: number;
    sessionTitle: string;
    sessionStatus: string;
    repositoryId: number;
    workspaceId: number;
    branch: string;
    changedPaths: string[];
  }[] = [];
  for (const sess of sessionList) {
    if (sess.archived) continue;
    const att = attachedBySession.get(sess.id) ?? [];
    for (const item of att) {
      const ws = workspaceById.get(item.workspaceId);
      if (!ws) continue;
      const patchText = extractPatchFromDiffSummary(item.diffSummary);
      const changedPaths = extractChangedPathsFromPatch(patchText);
      if (changedPaths.length === 0) continue;
      inputs.push({
        sessionId: sess.id,
        sessionTitle: sess.title,
        sessionStatus: sess.status,
        repositoryId: ws.repository_id,
        workspaceId: ws.id,
        branch: ws.branch,
        changedPaths,
      });
    }
  }
  const rawOverlaps = computeFileOverlaps(activeSessionId, inputs);
  const byFileKey: Record<
    string,
    { otherSessions: readonly { sessionId: number; sessionTitle: string; sessionStatus: string; workspaceId: number; branch: string }[] }
  > = {};
  for (const fileItem of multiRepoFilePatches) {
    const ws = workspaceById.get(fileItem.workspaceId);
    if (!ws) continue;
    const hit = rawOverlaps[`${ws.repository_id}:${fileItem.path}`];
    if (hit) byFileKey[fileItem.key] = { otherSessions: hit.otherSessions };
  }
  return byFileKey;
}

export function buildToolCallItems(
  toolCallList: readonly {
    readonly id: number;
    readonly tool_name: string;
    readonly label?: string | null;
    readonly status: string;
    readonly input_json?: string | null;
    readonly output_preview?: string | null;
    readonly duration_ms?: number | null;
    readonly created_at?: unknown;
  }[],
  stream: Parameters<typeof streamStateToToolCalls>[0],
): ToolCallRecord[] {
  const fromDb: ToolCallRecord[] = toolCallList.map((t) => {
    let parsedInput: Readonly<Record<string, unknown>> | undefined;
    if (t.input_json) {
      try {
        const raw = JSON.parse(t.input_json) as unknown;
        parsedInput =
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)
            : { value: raw };
      } catch {
        parsedInput = { raw: t.input_json };
      }
    }
    return {
      id: String(t.id),
      name: t.tool_name,
      label: t.label || undefined,
      status: t.status as ToolCallRecord['status'],
      input: parsedInput,
      output: t.output_preview || undefined,
      durationMs: t.duration_ms ?? undefined,
      startedAt: String(t.created_at),
    };
  });
  const live = streamStateToToolCalls(stream);
  return [...live, ...fromDb];
}

export function buildModelOptions(
  providerList: readonly {
    readonly id: number;
    readonly name: string;
    readonly provider: string;
    readonly status: string;
    readonly api_key_env?: string | null;
  }[],
  doctorReport: EnvironmentDoctorViewReport | null,
): ModelOption[] {
  const doctorByKey = new Map(
    (doctorReport?.items ?? []).map((c) => [c.id, c.connection === 'unverified' ? 'unverified' : c.status]),
  );
  return providerList.map((p) => {
    const prov = p.provider.toLowerCase();
    let readiness = p.status === 'rate_limited' ? 'cooling' : p.status;
    if (p.status === 'ready') {
      const check = doctorByKey.get(providerCheck(prov, p.api_key_env ?? undefined));
      readiness = !doctorReport ? 'checking' : check === 'ready' ? 'ready' : check && check !== 'unverified' ? 'setup needed' : 'unverified';
    }
    return {
      id: String(p.id),
      label: p.name.replace(/\s*\([^)]*\)\s*/g, '').trim() || p.name,
      tier: readiness,
      disabled: p.status === 'disabled',
    };
  });
}

export function buildRaceCandidates<
  TSession extends SelectorSessionRow & { readonly provider_account_id?: number | null; readonly tokens_used?: number | null },
  TWorkspace extends SelectorWorkspaceRow,
>(
  raceGroupName: string | null,
  sessionList: readonly TSession[],
  workspaceById: ReadonlyMap<number, TWorkspace>,
  providerList: readonly { readonly id: number; readonly model_id?: string | null }[],
): RaceCandidate[] {
  if (!raceGroupName) return [];
  const racers = sessionList.filter((s) => s.race_group === raceGroupName);
  return racers.map((r) => {
    const ws = workspaceById.get(r.workspace_id);
    const acct = providerList.find((p) => p.id === r.provider_account_id);
    const summary = ws?.diff_summary?.split('\n').slice(0, 4).join('\n') || 'Isolated worktree ready for inspection.';
    const status: RaceCandidate['status'] =
      r.status === 'failed' ? 'failed' : r.status === 'running' ? 'running' : 'completed';
    return {
      id: String(ws?.id ?? r.id),
      label: r.title,
      model: r.model_override || acct?.model_id || 'taksal-local',
      branch: ws?.branch,
      status,
      summary,
      filesChanged: ws?.files_changed ?? 0,
      insertions: ws?.insertions ?? 0,
      deletions: ws?.deletions ?? 0,
      tokens: r.tokens_used ?? 0,
      checks: [
        { label: 'Worktree', passed: Boolean(ws) },
        {
          label: 'Approvals',
          passed: r.status !== 'awaiting_approval' && r.status !== 'failed',
        },
      ],
    };
  });
}

export function selectObservedSessions<TSession extends SelectorSessionRow>(
  watchedSessionIds: readonly number[],
  sessionList: readonly TSession[],
): TSession[] {
  const explicit = watchedSessionIds
    .map((id) => sessionList.find((s) => s.id === id))
    .filter((s): s is TSession => Boolean(s));
  if (explicit.length > 0) return explicit.slice(0, 4);
  const candidates = sessionList
    .filter((s) => !s.archived)
    .sort((a, b) => {
      const score = (x: TSession) =>
        x.status === 'running' ? 3 : x.status === 'awaiting_approval' ? 2 : x.parent_session_id ? 1 : 0;
      return score(b) - score(a);
    });
  return candidates.slice(0, 4);
}
