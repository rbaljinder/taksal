/**
 * Autonomous Task Worklist Queue (`server/worklist.ts`).
 *
 * Wave 48.3: Persists a repo-native queue of queued/running/completed coding tasks in
 * `.taksal/worklist.json` so operators can batch multiple tasks or imported GitHub issues
 * with spend-cap guards, sequential/parallel dispatch, and morning summary digests.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type WorklistTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'paused_budget';

export interface WorklistTaskItem {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly source: 'manual' | 'github_issue' | 'connector';
  readonly status: WorklistTaskStatus;
  readonly branch?: string;
  readonly sessionId?: number;
  readonly prUrl?: string;
  readonly attempts?: number;
  readonly summary?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

function worklistPath(repoRoot: string): { readonly root: string; readonly dir: string; readonly abs: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, 'worklist.json');
  if (!abs.startsWith(`${root}/`)) {
    throw new Error('Worklist path escapes repository root.');
  }
  return { root, dir, abs };
}

export function loadWorklistTasks(repoRoot: string): WorklistTaskItem[] {
  const { abs } = worklistPath(repoRoot);
  if (!existsSync(abs)) return [];
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is WorklistTaskItem => Boolean(x && typeof x === 'object' && typeof (x as WorklistTaskItem).id === 'string'))
      .slice(0, 100);
  } catch {
    return [];
  }
}

export function saveWorklistTasks(repoRoot: string, items: readonly WorklistTaskItem[]): void {
  const { dir, abs } = worklistPath(repoRoot);
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, `${JSON.stringify(items.slice(0, 100), null, 2)}\n`, 'utf8');
}

export function enqueueWorklistTask(
  repoRoot: string,
  input: {
    readonly title: string;
    readonly prompt: string;
    readonly source?: 'manual' | 'github_issue' | 'connector';
    readonly branch?: string;
  },
  nowIso = new Date().toISOString(),
): { readonly created: WorklistTaskItem; readonly all: WorklistTaskItem[] } {
  const existing = loadWorklistTasks(repoRoot);
  const created: WorklistTaskItem = {
    id: `wl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim().slice(0, 120) || 'Queued coding task',
    prompt: input.prompt.trim().slice(0, 4000),
    source: input.source ?? 'manual',
    status: 'queued',
    ...(input.branch?.trim() ? { branch: input.branch.trim().slice(0, 96) } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const all = [...existing, created];
  saveWorklistTasks(repoRoot, all);
  return { created, all };
}

export function updateWorklistTaskStatus(
  repoRoot: string,
  taskId: string,
  patch: Partial<Pick<WorklistTaskItem, 'status' | 'sessionId' | 'branch' | 'prUrl' | 'attempts' | 'summary'>>,
  nowIso = new Date().toISOString(),
): WorklistTaskItem[] {
  const list = loadWorklistTasks(repoRoot);
  const next = list.map((item) =>
    item.id === taskId
      ? {
          ...item,
          ...patch,
          updatedAt: nowIso,
        }
      : item,
  );
  saveWorklistTasks(repoRoot, next);
  return next;
}

export function removeWorklistTask(repoRoot: string, taskId: string): WorklistTaskItem[] {
  const next = loadWorklistTasks(repoRoot).filter((item) => item.id !== taskId);
  saveWorklistTasks(repoRoot, next);
  return next;
}

export function buildWorklistDigestMarkdown(repoName: string, items: readonly WorklistTaskItem[]): string {
  const completed = items.filter((i) => i.status === 'completed').length;
  const queued = items.filter((i) => i.status === 'queued').length;
  const failed = items.filter((i) => i.status === 'failed' || i.status === 'paused_budget').length;
  const lines = [
    `## Autonomous Worklist Digest — ${repoName}`,
    '',
    `- **Completed:** ${completed} · **Queued:** ${queued} · **Attention/Paused:** ${failed}`,
    '',
    '| Status | Task | Branch | Summary |',
    '| --- | --- | --- | --- |',
    ...items.map(
      (i) =>
        `| \`${i.status}\` | ${i.title.replace(/\|/g, '\\|')} | \`${i.branch ?? '—'}\` | ${(i.summary ?? '—').slice(0, 100).replace(/\|/g, '\\|')} |`,
    ),
  ];
  return lines.join('\n');
}
