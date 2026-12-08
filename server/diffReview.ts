/**
 * AI Pre-PR Diff Review Engine (`server/diffReview.ts`).
 *
 * Parses unified Git diffs into exact `(file, newLine, content)` hunks and produces
 * structured, low-noise pre-PR review findings (`security`, `bug`, `hygiene`, `test`)
 * grounded with Mistri 1.7.0's `verifyVerbatimQuotes` & `verifyFactsSubset` so
 * hallucinated file paths or unverified code citations are dropped before reaching
 * `@pierre/diffs` gutter comments.
 */
import { existsSync } from 'node:fs';
import {
  classifyReviewOutcome,
  defineAgent,
  runAgentTurn,
  verifyFactsSubset,
  verifyVerbatimQuotes,
  type ReviewOutcomeClassification,
} from '@mistriwork/mistri/agents';
import type { ResolvedModelChain } from './providers.ts';
import { inspectWorktreeDiff } from './worktree.ts';

export type DiffReviewSeverity = 'high' | 'medium' | 'low';
export type DiffReviewCategory = 'security' | 'bug' | 'hygiene' | 'test';
export type DiffReviewVerdict = 'approve' | 'comment' | 'request_changes';

export interface DiffReviewFinding {
  readonly file: string;
  readonly line: number;
  readonly severity: DiffReviewSeverity;
  readonly category: DiffReviewCategory;
  readonly title: string;
  readonly detail: string;
  readonly suggestedFix: string;
  readonly quote?: string;
  readonly verified?: boolean;
}

export interface DiffReviewReport {
  readonly filesReviewed: number;
  readonly highCount: number;
  readonly mediumCount: number;
  readonly lowCount: number;
  readonly verdict: DiffReviewVerdict;
  readonly groundedCount: number;
  readonly droppedUngroundedCount: number;
  readonly findings: readonly DiffReviewFinding[];
  readonly summary: string;
}

interface AddedDiffLine {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/** Parse a unified diff into exact added `(file, line, text)` entries. */
export function parseAddedDiffLines(diffText: string): {
  readonly files: string[];
  readonly addedLines: AddedDiffLine[];
} {
  const files: string[] = [];
  const fileSet = new Set<string>();
  const addedLines: AddedDiffLine[] = [];

  let currentFile = '';
  let currentNewLine = 0;

  for (const rawLine of diffText.split('\n')) {
    const diffMatch = /^diff --git a\/.+? b\/(.+)$/.exec(rawLine);
    if (diffMatch) {
      currentFile = diffMatch[1]!.trim();
      if (currentFile && !fileSet.has(currentFile)) {
        fileSet.add(currentFile);
        files.push(currentFile);
      }
      currentNewLine = 0;
      continue;
    }

    const plusHeader = /^\+\+\+ b\/(.+)$/.exec(rawLine);
    if (plusHeader) {
      currentFile = plusHeader[1]!.trim();
      if (currentFile && !fileSet.has(currentFile)) {
        fileSet.add(currentFile);
        files.push(currentFile);
      }
      continue;
    }

    const hunkMatch = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine);
    if (hunkMatch) {
      currentNewLine = Number(hunkMatch[1]);
      continue;
    }

    if (!currentFile || currentNewLine <= 0) continue;

    if (rawLine.startsWith('+') && !rawLine.startsWith('+++')) {
      addedLines.push({
        file: currentFile,
        line: currentNewLine,
        text: rawLine.slice(1),
      });
      currentNewLine += 1;
    } else if (rawLine.startsWith('-')) {
      // Deletion does not advance the new-file line counter
    } else {
      currentNewLine += 1;
    }
  }

  return { files, addedLines };
}

interface ReviewRule {
  readonly category: DiffReviewCategory;
  readonly severity: DiffReviewSeverity;
  readonly pattern: RegExp;
  readonly skipTestFiles?: boolean;
  readonly skipCliFiles?: boolean;
  readonly title: string;
  readonly detail: string;
  readonly suggestedFix: string;
}

const REVIEW_RULES: readonly ReviewRule[] = [
  {
    category: 'security',
    severity: 'high',
    pattern: /\b(sk-ant-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/,
    skipTestFiles: true,
    title: 'Potential hardcoded secret or credential',
    detail: 'Added line appears to contain a raw API token or private key. Taksal enforces a zero-secret invariant.',
    suggestedFix: 'Move the credential to an environment variable and reference only its env-var name.',
  },
  {
    category: 'security',
    severity: 'high',
    pattern: /\b(?:eval|Function)\s*\(|dangerouslySetInnerHTML|rejectUnauthorized\s*:\s*false/,
    skipTestFiles: true,
    title: 'Unsafe dynamic execution or TLS bypass',
    detail: 'Dynamic code execution, raw HTML injection, or disabled TLS verification introduces a high-severity security risk.',
    suggestedFix: 'Replace with a safe parser/renderer or restore strict TLS verification.',
  },
  {
    category: 'security',
    severity: 'high',
    pattern: /\b(?:exec|execSync)\s*\(\s*`[^`]*\$\{/,
    skipTestFiles: true,
    title: 'Shell command string interpolation risk',
    detail: 'Interpolating variables into `exec`/`execSync` template strings risks shell command injection.',
    suggestedFix: 'Use `execFile`/`execFileSync` with an explicit argument array instead of shell interpolation.',
  },
  {
    category: 'bug',
    severity: 'medium',
    pattern: /\bdebugger\b/,
    skipTestFiles: true,
    title: 'Leftover `debugger` statement',
    detail: 'A `debugger` breakpoint will pause execution in browser/Node inspector sessions.',
    suggestedFix: 'Remove the `debugger` statement before committing.',
  },
  {
    category: 'hygiene',
    severity: 'medium',
    pattern: /\bconsole\.(?:log|debug)\s*\(/,
    skipTestFiles: true,
    skipCliFiles: true,
    title: 'Debug `console.log` left in production code',
    detail: 'Unstructured console logging in UI/server modules creates noisy runtime output.',
    suggestedFix: 'Remove debug logging or route structured diagnostics through a dedicated handler.',
  },
  {
    category: 'bug',
    severity: 'medium',
    pattern: /\bas\s+any\b/,
    skipTestFiles: true,
    title: 'Unsafe `as any` type assertion',
    detail: 'Casting to `any` bypasses TypeScript checks and can hide runtime shape mismatches.',
    suggestedFix: 'Narrow the value with a type guard or explicit interface instead of `as any`.',
  },
  {
    category: 'hygiene',
    severity: 'low',
    pattern: /\/\/\s*(?:TODO|FIXME|HACK)\b/i,
    skipTestFiles: true,
    title: 'Unresolved TODO / FIXME marker in diff',
    detail: 'A newly introduced TODO/FIXME/HACK comment may represent unfinished work.',
    suggestedFix: 'Resolve the item before opening a PR or link a tracked issue.',
  },
];

const SEVERITY_ORDER: Record<DiffReviewSeverity, number> = { high: 0, medium: 1, low: 2 };

function deriveVerdict(highCount: number, mediumCount: number, totalFindings: number): DiffReviewVerdict {
  if (highCount > 0) return 'request_changes';
  if (mediumCount > 0 || totalFindings > 0) return 'comment';
  return 'approve';
}

/** Analyze a unified diff string and return structured pre-PR review findings. */
export function analyzeUnifiedDiffForReview(diffText: string): DiffReviewReport {
  const { files, addedLines } = parseAddedDiffLines(diffText);
  const findings: DiffReviewFinding[] = [];
  const seen = new Set<string>();

  for (const entry of addedLines) {
    const isTestFile = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(entry.file);
    const isCliFile = /(?:^|\/)(?:bin|scripts)\//i.test(entry.file);
    const trimmed = entry.text.trim();
    if (!trimmed) continue;

    for (const rule of REVIEW_RULES) {
      if (rule.skipTestFiles && isTestFile) continue;
      if (rule.skipCliFiles && isCliFile) continue;
      if (!rule.pattern.test(entry.text)) continue;

      const dedupKey = `${entry.file}:${entry.line}:${rule.title}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      findings.push({
        file: entry.file,
        line: entry.line,
        severity: rule.severity,
        category: rule.category,
        title: rule.title,
        detail: rule.detail,
        suggestedFix: rule.suggestedFix,
        quote: trimmed.slice(0, 140),
        verified: true,
      });
    }
  }

  // Test coverage check: warn if 2+ production TS/JS files changed with zero test files updated
  const prodFiles = files.filter(
    (f) => /\.(?:ts|tsx|js|jsx|mjs)$/.test(f) && !/(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\./i.test(f),
  );
  const testFiles = files.filter((f) => /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\./i.test(f));
  if (prodFiles.length >= 2 && testFiles.length === 0) {
    findings.push({
      file: prodFiles[0]!,
      line: 1,
      severity: 'low',
      category: 'test',
      title: 'No test changes accompany production edits',
      detail: `${prodFiles.length} production source file(s) changed (${prodFiles.slice(0, 3).join(', ')}) without matching test updates.`,
      suggestedFix: 'Add or update unit/integration tests covering the new behavior before opening a PR.',
      verified: true,
    });
  }

  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  const capped = findings.slice(0, 12);
  const highCount = capped.filter((f) => f.severity === 'high').length;
  const mediumCount = capped.filter((f) => f.severity === 'medium').length;
  const lowCount = capped.filter((f) => f.severity === 'low').length;

  const summary =
    files.length === 0
      ? 'No modified files in the current worktree diff to review.'
      : capped.length === 0
        ? `AI Pre-PR Review clean across ${files.length} changed file(s) — 0 security, bug, or hygiene findings.`
        : `AI Pre-PR Review scanned ${files.length} file(s): ${capped.length} finding(s) (${highCount} high, ${mediumCount} medium, ${lowCount} low).`;

  return {
    filesReviewed: files.length,
    highCount,
    mediumCount,
    lowCount,
    verdict: deriveVerdict(highCount, mediumCount, capped.length),
    groundedCount: capped.length,
    droppedUngroundedCount: 0,
    findings: capped,
    summary,
  };
}

/**
 * Parse a structured JSON array of findings returned by a live LLM deep review pass.
 * Grounded via Mistri 1.7.0 `verifyFactsSubset` (file allowlist) and `verifyVerbatimQuotes`
 * (when a `quote` snippet and `sourceDiffText` are provided) so hallucinated citations are rejected.
 */
export function parseLlmReviewFindingsJson(
  rawText: string,
  validFiles?: readonly string[],
  sourceDiffText?: string,
): readonly DiffReviewFinding[] {
  return parseAndGroundLlmReviewFindings(rawText, validFiles, sourceDiffText).findings;
}

export function parseAndGroundLlmReviewFindings(
  rawText: string,
  validFiles?: readonly string[],
  sourceDiffText?: string,
): { readonly findings: readonly DiffReviewFinding[]; readonly droppedUngroundedCount: number } {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const startIdx = cleaned.indexOf('[');
  const endIdx = cleaned.lastIndexOf(']');
  if (startIdx === -1 || endIdx <= startIdx) {
    return { findings: [], droppedUngroundedCount: 0 };
  }

  try {
    const parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1)) as unknown;
    if (!Array.isArray(parsed)) return { findings: [], droppedUngroundedCount: 0 };
    const out: DiffReviewFinding[] = [];
    let droppedUngroundedCount = 0;

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const file = typeof obj.file === 'string' ? obj.file.trim() : '';
      const line = typeof obj.line === 'number' && Number.isFinite(obj.line) ? Math.max(1, Math.floor(obj.line)) : 1;
      const severity: DiffReviewSeverity =
        obj.severity === 'high' || obj.severity === 'medium' || obj.severity === 'low' ? obj.severity : 'medium';
      const category: DiffReviewCategory =
        obj.category === 'security' || obj.category === 'bug' || obj.category === 'hygiene' || obj.category === 'test'
          ? obj.category
          : 'bug';
      const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 120) : '';
      const detail = typeof obj.detail === 'string' ? obj.detail.trim().slice(0, 320) : '';
      const suggestedFix = typeof obj.suggestedFix === 'string' ? obj.suggestedFix.trim().slice(0, 260) : '';
      const quote = typeof obj.quote === 'string' ? obj.quote.trim().slice(0, 200) : '';
      if (!file || !title) continue;

      if (validFiles && validFiles.length > 0) {
        const factCheck = verifyFactsSubset([file], validFiles, { ignoreCase: false });
        if (!factCheck.ok) {
          droppedUngroundedCount += 1;
          continue;
        }
      }

      let verified = !quote;
      if (quote && sourceDiffText) {
        const quoteCheck = verifyVerbatimQuotes([quote], sourceDiffText, {
          normalizeWhitespace: true,
          minLength: 4,
        });
        if (!quoteCheck.ok) {
          droppedUngroundedCount += 1;
          continue;
        }
        verified = true;
      }

      out.push({
        file,
        line,
        severity,
        category,
        title,
        detail: detail || title,
        suggestedFix: suggestedFix || 'Review and fix this finding before merging.',
        ...(quote ? { quote } : {}),
        verified,
      });
      if (out.length >= 8) break;
    }
    return { findings: out, droppedUngroundedCount };
  } catch {
    return { findings: [], droppedUngroundedCount: 0 };
  }
}

/** Classify how much an operator accepted vs edited an AI-drafted review comment using Mistri 1.7.0 `classifyReviewOutcome`. */
export function classifyDiffReviewEdit(
  aiDraft: string,
  operatorFinalText: string | null | undefined,
): ReviewOutcomeClassification {
  return classifyReviewOutcome(aiDraft, operatorFinalText);
}

/** Merge & deduplicate deterministic static findings with live LLM deep findings. */
export function mergeDiffReviewFindings(
  staticReport: DiffReviewReport,
  llmFindings: readonly DiffReviewFinding[],
  usedDeepLlm: boolean,
  droppedUngroundedCount = 0,
): DiffReviewReport {
  const merged: DiffReviewFinding[] = [...staticReport.findings];
  const seen = new Set(staticReport.findings.map((f) => `${f.file}:${f.line}:${f.category}`));

  for (const lf of llmFindings) {
    const key = `${lf.file}:${lf.line}:${lf.category}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(lf);
  }

  merged.sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line,
  );
  const capped = merged.slice(0, 14);
  const highCount = capped.filter((f) => f.severity === 'high').length;
  const mediumCount = capped.filter((f) => f.severity === 'medium').length;
  const lowCount = capped.filter((f) => f.severity === 'low').length;
  const groundedCount = capped.filter((f) => f.verified !== false).length;
  const totalDropped = staticReport.droppedUngroundedCount + droppedUngroundedCount;
  const tag = usedDeepLlm ? 'Hybrid Deep + Static' : 'Pre-PR';
  const dropNote = totalDropped > 0 ? ` (${totalDropped} ungrounded LLM citation(s) filtered)` : '';

  const summary =
    staticReport.filesReviewed === 0
      ? staticReport.summary
      : capped.length === 0
        ? `${tag} Diff Review clean across ${staticReport.filesReviewed} changed file(s) — 0 security, bug, or hygiene findings.${dropNote}`
        : `${tag} Diff Review scanned ${staticReport.filesReviewed} file(s): ${capped.length} finding(s) (${highCount} high, ${mediumCount} medium, ${lowCount} low).${dropNote}`;

  return {
    filesReviewed: staticReport.filesReviewed,
    highCount,
    mediumCount,
    lowCount,
    verdict: deriveVerdict(highCount, mediumCount, capped.length),
    groundedCount,
    droppedUngroundedCount: totalDropped,
    findings: capped,
    summary,
  };
}

/** Run pre-PR diff review against a live worktree path (optionally running a read-only deep LLM pass when configured). */
export async function reviewWorktreeDiff(
  worktreePath: string,
  fallbackDiffSummary?: string | null,
  options?: {
    readonly mode?: 'fast' | 'deep';
    readonly liveModel?: ResolvedModelChain['model'];
    readonly liveModelId?: string;
    readonly runLlmReview?: (diffExcerpt: string, files: readonly string[]) => Promise<string>;
  },
): Promise<DiffReviewReport> {
  let diffText = fallbackDiffSummary || '';
  if (existsSync(worktreePath)) {
    const live = await inspectWorktreeDiff(worktreePath);
    diffText = live.diffSummary || fallbackDiffSummary || '';
  }
  const staticReport = analyzeUnifiedDiffForReview(diffText);
  const hasRunner = Boolean(options?.runLlmReview || options?.liveModel);
  if (options?.mode !== 'deep' || !hasRunner || staticReport.filesReviewed === 0) {
    return staticReport;
  }
  try {
    const { files } = parseAddedDiffLines(diffText);
    const excerpt = diffText.slice(0, 14_000);
    let raw = '';
    if (options.runLlmReview) {
      raw = await options.runLlmReview(excerpt, files);
    } else if (options.liveModel) {
      const reviewer = defineAgent({
        id: 'taksal-diff-reviewer',
        description: 'Read-only structured pre-PR diff reviewer.',
        model: options.liveModelId || 'claude-sonnet-4-6',
        instructions:
          'You are a strict, concise code reviewer. Inspect the unified diff and output ONLY a JSON array (max 6 items) of concrete bugs, race conditions, or security defects with keys: file, line (integer), severity ("high"|"medium"|"low"), category ("security"|"bug"|"hygiene"|"test"), title, detail, suggestedFix, quote (exact verbatim line snippet from the diff). Output [] if clean.',
        tools: [],
        limits: { maxSteps: 1, maxOutputTokens: 1600 },
      });
      const turn = await runAgentTurn(
        reviewer,
        `Changed files: ${files.join(', ')}\n\nUnified diff:\n${excerpt}`,
        {
          model: options.liveModel,
          principal: { accountId: 'operator', roles: ['operator'] },
          budget: { maxCostUsd: 0.15 },
        },
      );
      raw = turn.text ?? '';
    }
    const { findings: llmFindings, droppedUngroundedCount } = parseAndGroundLlmReviewFindings(raw, files, excerpt);
    return mergeDiffReviewFindings(staticReport, llmFindings, true, droppedUngroundedCount);
  } catch {
    // Graceful offline / timeout fallback to deterministic static pass.
    return staticReport;
  }
}
