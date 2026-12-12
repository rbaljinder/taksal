/**
 * Automated PR Review-Comment Auto-Fixer ("Bugbot" Loop) (`server/prAutoFixer.ts`).
 *
 * Wave 64.1:
 * - Classifies unresolved GitHub PR review threads into actionable fixes vs. discussion-only questions.
 * - Produces a deterministic, scoped fix prompt + per-thread checklist ready for unattended agent + test runs.
 * - Generates concise, verifiable per-thread GitHub reply bodies citing commit SHA & test pass summary.
 * - Persists an audit ledger in `.taksal/pr-autofix.json`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface PrReviewThreadInput {
  readonly id: string;
  readonly path: string;
  readonly line?: number | null;
  readonly author: string;
  readonly body: string;
  readonly resolved?: boolean;
}

export type PrThreadCategory = 'security_or_bug' | 'code_fix' | 'style_nit' | 'question_only';

export interface ClassifiedPrThread {
  readonly id: string;
  readonly path: string;
  readonly line: number | null;
  readonly author: string;
  readonly body: string;
  readonly category: PrThreadCategory;
  readonly actionable: boolean;
  readonly priority: number;
}

export interface PrAutoFixPlan {
  readonly prNumber: number;
  readonly repoSlug: string;
  readonly totalUnresolved: number;
  readonly actionableCount: number;
  readonly skippedQuestionsCount: number;
  readonly threads: readonly ClassifiedPrThread[];
  readonly scopedPrompt: string;
}

export interface PrAutoFixLedgerEntry {
  readonly id: string;
  readonly prNumber: number;
  readonly repoSlug: string;
  readonly threadsAddressed: number;
  readonly commitSha?: string;
  readonly testsPassed: boolean;
  readonly summary: string;
  readonly createdAt: string;
}

const SECURITY_OR_BUG_RX =
  /\b(bug|crash|race|leak|null|undefined|overflow|injection|xss|csrf|ssrf|auth|secret|token|security|panic|deadlock|broken|fail|error|exception|wrong|incorrect)\b/i;
const STYLE_NIT_RX = /\b(nit|typo|rename|format|indent|comment|docstring|naming|cleanup|unused|lint)\b/i;
const CODE_FIX_RX =
  /\b(fix|change|update|replace|remove|add|extract|handle|check|validate|guard|return|use|should|must|please|suggest|```suggestion)\b/i;

/** Classify a single unresolved PR review thread into actionable vs. question-only. */
export function classifyPrReviewThread(thread: PrReviewThreadInput): ClassifiedPrThread {
  const body = thread.body.trim();
  let category: PrThreadCategory = 'code_fix';
  let actionable = true;
  let priority = 2;

  if (SECURITY_OR_BUG_RX.test(body)) {
    category = 'security_or_bug';
    actionable = true;
    priority = 1;
  } else if (STYLE_NIT_RX.test(body)) {
    category = 'style_nit';
    actionable = true;
    priority = 3;
  } else if (CODE_FIX_RX.test(body)) {
    category = 'code_fix';
    actionable = true;
    priority = 2;
  } else if (body.endsWith('?') && body.length < 220) {
    category = 'question_only';
    actionable = false;
    priority = 4;
  }

  return {
    id: thread.id,
    path: thread.path,
    line: typeof thread.line === 'number' && Number.isFinite(thread.line) ? thread.line : null,
    author: thread.author || 'reviewer',
    body: body.slice(0, 600),
    category,
    actionable,
    priority,
  };
}

/** Build a prioritized, test-gated Bugbot auto-fix plan from unresolved PR review threads. */
export function buildPrAutoFixPlan(params: {
  readonly prNumber: number;
  readonly repoSlug: string;
  readonly threads: readonly PrReviewThreadInput[];
}): PrAutoFixPlan {
  const unresolved = params.threads.filter((t) => !t.resolved && t.body.trim().length > 0);
  const classified = unresolved
    .map(classifyPrReviewThread)
    .sort((a, b) => a.priority - b.priority || a.path.localeCompare(b.path));

  const actionable = classified.filter((t) => t.actionable);
  const skippedQuestions = classified.length - actionable.length;

  const lines: string[] = [
    `Auto-fix ${actionable.length} actionable unresolved review thread(s) on PR #${params.prNumber} (${params.repoSlug}):`,
    '',
  ];
  for (let i = 0; i < actionable.length; i += 1) {
    const t = actionable[i]!;
    const loc = t.line ? `${t.path}:${t.line}` : t.path;
    lines.push(`${i + 1}. [${t.category}] ${loc} (@${t.author}): ${t.body.replace(/\s+/g, ' ').slice(0, 220)}`);
  }
  lines.push(
    '',
    'Requirements:',
    '- Make minimal, surgical edits addressing each actionable review item above.',
    '- Run the repository test suite and confirm 0 regressions before committing.',
    '- Summarize each addressed thread with its file path and verification evidence.',
  );

  return {
    prNumber: params.prNumber,
    repoSlug: params.repoSlug,
    totalUnresolved: classified.length,
    actionableCount: actionable.length,
    skippedQuestionsCount: skippedQuestions,
    threads: classified,
    scopedPrompt: lines.join('\n'),
  };
}

/** Format a verifiable GitHub PR thread reply citing commit SHA and test verification. */
export function formatPrAutoFixReply(params: {
  readonly thread: Pick<ClassifiedPrThread, 'path' | 'line' | 'category'>;
  readonly summary: string;
  readonly commitSha?: string;
  readonly testsSummary?: string;
}): string {
  const loc = params.thread.line ? `\`${params.thread.path}:${params.thread.line}\`` : `\`${params.thread.path}\``;
  const parts = [
    `Addressed in ${loc}${params.commitSha ? ` (\`${params.commitSha.slice(0, 7)}\`)` : ''}: ${params.summary.trim()}`,
  ];
  if (params.testsSummary?.trim()) {
    parts.push(`Verification: ${params.testsSummary.trim()}`);
  }
  return parts.join('\n\n');
}

function ledgerPath(repoRoot: string): { readonly dir: string; readonly abs: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, 'pr-autofix.json');
  if (!abs.startsWith(`${root}/`)) throw new Error('PR auto-fix ledger escapes repository root.');
  return { dir, abs };
}

export function loadPrAutoFixHistory(repoRoot: string): readonly PrAutoFixLedgerEntry[] {
  const { abs } = ledgerPath(repoRoot);
  if (!existsSync(abs)) return [];
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as { entries?: PrAutoFixLedgerEntry[] };
    return Array.isArray(parsed.entries) ? parsed.entries.slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function recordPrAutoFixRun(
  repoRoot: string,
  entry: Omit<PrAutoFixLedgerEntry, 'id' | 'createdAt'>,
): { readonly created: PrAutoFixLedgerEntry; readonly all: readonly PrAutoFixLedgerEntry[] } {
  const { dir, abs } = ledgerPath(repoRoot);
  const prev = loadPrAutoFixHistory(repoRoot);
  const created: PrAutoFixLedgerEntry = {
    id: `autofix-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    prNumber: entry.prNumber,
    repoSlug: entry.repoSlug,
    threadsAddressed: entry.threadsAddressed,
    ...(entry.commitSha ? { commitSha: entry.commitSha } : {}),
    testsPassed: entry.testsPassed,
    summary: entry.summary.slice(0, 320),
    createdAt: new Date().toISOString(),
  };
  const all = [created, ...prev].slice(0, 50);
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, JSON.stringify({ version: 1, entries: all }, null, 2), 'utf8');
  return { created, all };
}
