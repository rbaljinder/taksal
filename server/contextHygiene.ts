import { lstatSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

export interface HygieneSessionLike {
  id: number;
  title: string;
  agent_role?: string | null;
  model_override?: string | null;
  turns_count?: number | null;
  tokens_used?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  token_budget?: number | null;
  auto_compact_pct?: number | null;
}

export interface HygieneMessageLike {
  id: number;
  role: string;
  content: string;
  created_at?: string | null;
}

export interface HygieneContextItemLike {
  id: number;
  kind: string;
  title: string;
  content?: string | null;
  ref?: string | null;
  source_ref?: string | null;
  pinned?: number | boolean | null;
  updated_at?: string | null;
  created_at?: string | null;
}

export interface StalePinnedFile {
  id: number;
  title: string;
  path: string;
  reason: 'modified' | 'missing' | 'outside_worktree';
  diskMtimeIso?: string;
  pinnedAtIso?: string | null;
}

export interface SessionHygieneReport {
  sessionId: number;
  tokensUsed: number;
  tokenBudget: number;
  pressurePct: number;
  autoCompactPct: number;
  turnCount: number;
  status: 'healthy' | 'elevated' | 'critical';
  shouldCompact: boolean;
  stalePinnedFiles: StalePinnedFile[];
  summaryRecommendation: string;
}

function safeResolveInWorktree(worktreePath: string, candidatePath: string): string | null {
  try {
    const realRoot = realpathSync(worktreePath);
    const joined = isAbsolute(candidatePath) ? candidatePath : resolve(realRoot, candidatePath);
    const rel = relative(realRoot, joined);
    if (rel.startsWith('..') || isAbsolute(rel)) return null;
    const lst = lstatSync(joined);
    if (lst.isSymbolicLink()) {
      const realTarget = realpathSync(joined);
      const realRel = relative(realRoot, realTarget);
      if (realRel.startsWith('..') || isAbsolute(realRel)) return null;
    }
    return joined;
  } catch {
    return null;
  }
}

export function detectStalePinnedFiles(
  contextItems: readonly HygieneContextItemLike[],
  worktreePath?: string | null,
): StalePinnedFile[] {
  if (!worktreePath) return [];
  let realRoot: string;
  try {
    realRoot = realpathSync(worktreePath);
  } catch {
    return [];
  }

  const stale: StalePinnedFile[] = [];
  for (const item of contextItems) {
    if (!item.pinned) continue;
    const kind = String(item.kind || '').toLowerCase();
    if (kind !== 'file' && kind !== 'code_ref') continue;
    const rawRef = String(item.source_ref || item.ref || item.title || '').trim();
    if (!rawRef || rawRef.startsWith('http://') || rawRef.startsWith('https://')) continue;
    const cleanRel = rawRef.replace(/:\d+(?:-\d+)?$/, '').trim();
    if (!cleanRel) continue;
    const pinnedAt = item.updated_at ?? item.created_at ?? null;

    const joined = isAbsolute(cleanRel) ? cleanRel : resolve(realRoot, cleanRel);
    const rel = relative(realRoot, joined);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      stale.push({
        id: item.id,
        title: item.title,
        path: cleanRel,
        reason: 'outside_worktree',
        pinnedAtIso: pinnedAt,
      });
      continue;
    }

    const safeTarget = safeResolveInWorktree(realRoot, cleanRel);
    if (!safeTarget) {
      stale.push({
        id: item.id,
        title: item.title,
        path: cleanRel,
        reason: 'missing',
        pinnedAtIso: pinnedAt,
      });
      continue;
    }

    try {
      const st = statSync(safeTarget);
      const pinnedAtMs = pinnedAt ? Date.parse(pinnedAt) : NaN;
      if (Number.isFinite(pinnedAtMs) && st.mtimeMs > pinnedAtMs + 1_000) {
        stale.push({
          id: item.id,
          title: item.title,
          path: cleanRel,
          reason: 'modified',
          diskMtimeIso: new Date(st.mtimeMs).toISOString(),
          pinnedAtIso: pinnedAt,
        });
      }
    } catch {
      stale.push({
        id: item.id,
        title: item.title,
        path: cleanRel,
        reason: 'missing',
        pinnedAtIso: pinnedAt,
      });
    }
  }
  return stale;
}

export function assessSessionContextHygiene(params: {
  session: HygieneSessionLike;
  messages: readonly HygieneMessageLike[];
  contextItems: readonly HygieneContextItemLike[];
  worktreePath?: string | null;
}): SessionHygieneReport {
  const { session, messages, contextItems, worktreePath } = params;
  const tokenBudget = Math.max(10_000, Number(session.token_budget) || 120_000);
  const autoCompactPct = Math.min(95, Math.max(50, Number(session.auto_compact_pct) || 80));
  const tokensUsed = Math.max(0, Number(session.tokens_used) || 0);
  const pressurePct = Math.min(100, Math.round((tokensUsed / tokenBudget) * 100));
  const turnCount = Math.max(Number(session.turns_count) || 0, messages.filter((m) => m.role === 'user').length);
  const stalePinnedFiles = detectStalePinnedFiles(contextItems, worktreePath);

  const status: SessionHygieneReport['status'] =
    pressurePct >= autoCompactPct || turnCount >= 40
      ? 'critical'
      : pressurePct >= Math.max(55, autoCompactPct - 18) || turnCount >= 22 || stalePinnedFiles.length > 0
        ? 'elevated'
        : 'healthy';

  const shouldCompact = status === 'critical' || (pressurePct >= 72 && turnCount >= 18);

  let summaryRecommendation = 'Context window is healthy and focused.';
  if (status === 'critical') {
    summaryRecommendation = `Context is at ${pressurePct}% (${turnCount} turns). Use Compact & Continue to spin up a crisp linked thread with preserved decisions and fresh files.`;
  } else if (stalePinnedFiles.length > 0) {
    summaryRecommendation = `${stalePinnedFiles.length} pinned file(s) changed on disk since pinning (${stalePinnedFiles.map((f) => f.path).slice(0, 2).join(', ')}). Refresh or Compact & Continue before the next turn.`;
  } else if (status === 'elevated') {
    summaryRecommendation = `Context pressure is ${pressurePct}% (${turnCount} turns). Consider compacting soon to keep responses sharp and fast.`;
  }

  return {
    sessionId: session.id,
    tokensUsed,
    tokenBudget,
    pressurePct,
    autoCompactPct,
    turnCount,
    status,
    shouldCompact,
    stalePinnedFiles,
    summaryRecommendation,
  };
}

function compactLine(text: string, maxLen = 220): string {
  const single = String(text || '').replace(/\s+/g, ' ').trim();
  if (single.length <= maxLen) return single;
  return `${single.slice(0, maxLen - 1).trimEnd()}…`;
}

export function buildCompactContinuationBrief(params: {
  session: HygieneSessionLike;
  messages: readonly HygieneMessageLike[];
  contextItems: readonly HygieneContextItemLike[];
  staleFileIds?: ReadonlySet<number>;
}): string {
  const { session, messages, contextItems, staleFileIds } = params;
  const userMsgs = messages.filter((m) => m.role === 'user' && m.content.trim().length > 0);
  const assistantMsgs = messages.filter((m) => m.role === 'assistant' && m.content.trim().length > 0);

  const firstGoal = userMsgs[0] ? compactLine(userMsgs[0].content, 280) : session.title;
  const recentRequests = userMsgs.slice(-3).map((m) => `- ${compactLine(m.content, 190)}`);
  const recentOutcomes = assistantMsgs.slice(-3).map((m) => `- ${compactLine(m.content, 220)}`);
  const activePins = contextItems
    .filter((item) => Boolean(item.pinned) && !(staleFileIds && staleFileIds.has(item.id)))
    .slice(0, 12)
    .map((item) => `- [${item.kind}] ${item.title}${item.source_ref ? ` (${item.source_ref})` : ''}`);

  const sections = [
    `# Continuation Handoff from Session #${session.id}: ${session.title}`,
    '',
    '## Original Objective',
    firstGoal,
    '',
    '## Latest User Directives',
    ...(recentRequests.length > 0 ? recentRequests : ['- Continue active task on this worktree.']),
    '',
    '## Recent Agent Progress & Decisions',
    ...(recentOutcomes.length > 0 ? recentOutcomes : ['- No assistant replies recorded yet.']),
  ];

  if (activePins.length > 0) {
    sections.push('', '## Carried-Over Pinned Context', ...activePins);
  }

  const joined = sections.join('\n').trim();
  return joined.length > 4_000 ? `${joined.slice(0, 3_980).trimEnd()}\n…` : joined;
}
