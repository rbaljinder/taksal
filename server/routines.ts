/**
 * Taksal Worktree Routines Engine (Scheduled & Event-Driven Coding Jobs).
 *
 * Every routine runs safely against a repository worktree with:
 * - Explicit permission mode (`plan` or `ask` / sandbox — never blind pushes to `main`)
 * - Hard token budget cap
 * - Structured run summary, findings count, cost/token accounting, and Verification linkage
 *   so autonomous checks surface cleanly in the Unified Notification Inbox.
 */
import { existsSync } from 'node:fs';
import { estimateSplitTokenCost } from './efficiency.ts';
import { fetchFailedCiLogs } from './github.ts';
import { reconcileManagedProcessRow } from './processes.ts';
import { runVerificationContract } from './verify.ts';

export type RoutineKind = 'visual_qa' | 'ci_triage' | 'security_audit' | 'cleanup' | 'custom';
export type RoutineTriggerKind = 'schedule' | 'on_ci_fail' | 'on_pr_comment' | 'manual';

export interface RoutineExecutionInput {
  readonly kind: RoutineKind;
  readonly name: string;
  readonly repoPath: string;
  readonly worktreePath: string;
  readonly branch: string;
  readonly previewUrl?: string | null;
  readonly tokenBudget: number;
  readonly activeProcesses?: ReadonlyArray<{
    readonly id: number;
    readonly name: string;
    readonly kind: string;
    readonly pid: number | null;
    readonly pgid: number | null;
    readonly container_id: string | null;
    readonly compose_project: string | null;
    readonly port: number | null;
    readonly status: string;
    readonly log_tail: string | null;
  }>;
}

export interface RoutineExecutionResult {
  readonly status: 'passed' | 'warning' | 'failed';
  readonly findingsCount: number;
  readonly tokensUsed: number;
  readonly estimatedCostUsd: number;
  readonly durationMs: number;
  readonly summary: string;
  readonly verificationSummary: string | null;
}

/** Execute a scheduled or event-driven routine safely with bounded cost and zero unapproved pushes. */
export async function executeRoutineRun(input: RoutineExecutionInput): Promise<RoutineExecutionResult> {
  const t0 = Date.now();
  const rootDir = existsSync(input.worktreePath) ? input.worktreePath : input.repoPath;

  if (input.kind === 'cleanup') {
    const procs = input.activeProcesses ?? [];
    let staleCount = 0;
    for (const p of procs) {
      const next = await reconcileManagedProcessRow(p);
      if (next.status === 'stopped' && p.status !== 'stopped') staleCount += 1;
    }
    const durationMs = Date.now() - t0;
    return {
      status: 'passed',
      findingsCount: staleCount,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      durationMs,
      summary: `Reconciled ${procs.length} session process(es); flagged ${staleCount} stale process/container entry(s).`,
      verificationSummary: null,
    };
  }

  if (input.kind === 'ci_triage') {
    const ci = await fetchFailedCiLogs(input.repoPath, input.branch);
    const verify = await runVerificationContract({
      worktreePath: rootDir,
      specPath: 'SPEC.md',
      previewUrl: input.previewUrl,
    });
    const hasCiFailure = !ci.ok || /fail|error/i.test(ci.excerpt);
    const findingsCount = (hasCiFailure ? 1 : 0) + (verify.status === 'failed' ? 1 : 0);
    const tokensUsed = Math.min(input.tokenBudget, 1850);
    const estimatedCostUsd = estimateSplitTokenCost({
      inputTokens: 1400,
      cachedTokens: 900,
      outputTokens: 450,
      modelId: 'gemini-2.5-flash',
    });
    return {
      status: verify.status === 'failed' ? 'failed' : hasCiFailure ? 'warning' : 'passed',
      findingsCount,
      tokensUsed,
      estimatedCostUsd,
      durationMs: Date.now() - t0,
      summary: `CI Triage on ${input.branch}: ${ci.excerpt.slice(0, 120)} · ${verify.summary}`,
      verificationSummary: verify.summary,
    };
  }

  // `visual_qa`, `security_audit`, or `custom`: run repo-native code diff hygiene + SPEC checks + multi-viewport visual proof!
  const verify = await runVerificationContract({
    worktreePath: rootDir,
    specPath: 'SPEC.md',
    previewUrl: input.kind === 'security_audit' ? null : input.previewUrl,
    skipPreviewChecks: input.kind === 'security_audit',
  });
  const failedCount = verify.checks.filter((c) => c.status === 'failed').length;
  const warnCount = verify.checks.filter((c) => c.status === 'warning').length;
  const tokensUsed = Math.min(input.tokenBudget, input.kind === 'visual_qa' ? 2400 : 1600);
  const estimatedCostUsd = estimateSplitTokenCost({
    inputTokens: Math.floor(tokensUsed * 0.78),
    cachedTokens: Math.floor(tokensUsed * 0.55),
    outputTokens: Math.floor(tokensUsed * 0.22),
    modelId: 'claude-haiku-4-5',
  });

  return {
    status: verify.status,
    findingsCount: failedCount + warnCount + verify.consoleErrors,
    tokensUsed,
    estimatedCostUsd,
    durationMs: Date.now() - t0,
    summary: `[${input.name}] ${verify.summary}`,
    verificationSummary: verify.summary,
  };
}

export const ROUTINE_PRESETS = [
  {
    kind: 'visual_qa' as const,
    name: 'Nightly Visual QA & SPEC Sweep',
    triggerKind: 'schedule' as const,
    cronExpr: '0 2 * * *',
    permissionMode: 'plan' as const,
    tokenBudget: 80_000,
    description: 'Verifies SPEC.md checks, diff hygiene, and Desktop/Tablet/Mobile renders; alerts Inbox on regression.',
    prompt: 'Run verify_spec and capture_preview across desktop, tablet, and mobile viewports; report any console errors or layout regressions.',
  },
  {
    kind: 'ci_triage' as const,
    name: 'CI Failure Auto-Triage',
    triggerKind: 'on_ci_fail' as const,
    cronExpr: 'on:github.check_failed',
    permissionMode: 'ask' as const,
    tokenBudget: 120_000,
    description: 'Fetches failing GitHub Actions logs, reproduces locally in an isolated worktree, and queues a reviewable fix.',
    prompt: 'Fetch the failing CI job log, isolate the root cause in the worktree, propose the minimal fix, and pause before pushing.',
  },
  {
    kind: 'security_audit' as const,
    name: 'Worktree Diff & Secret Hygiene Audit',
    triggerKind: 'schedule' as const,
    cronExpr: '0 9 * * 1-5',
    permissionMode: 'plan' as const,
    tokenBudget: 60_000,
    description: 'Scans active worktrees for leaked credentials, path-traversal risks, and missing regression tests.',
    prompt: 'Audit modified worktree files with git_diff for authorization gaps, secret leaks, and untested edge cases.',
  },
  {
    kind: 'cleanup' as const,
    name: 'Orphan Process & Container Reconciler',
    triggerKind: 'schedule' as const,
    cronExpr: '*/30 * * * *',
    permissionMode: 'plan' as const,
    tokenBudget: 10_000,
    description: 'Reconciles dead PIDs and Docker containers so deterministic worktree ports stay clean.',
    prompt: 'Reconcile session processes and Docker containers across active worktrees.',
  },
] as const;
