/**
 * Taksal agent evaluation suite built on Mistri 1.7.0 (`defineAgentEval`, `runAgentEval`
 * with native `sandbox` injection, refusal-safe `withAiUsageTracking`, and
 * `compareEvalSummaries` regression gating) and `@mistriwork/acp` worktrees.
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  checkPromptDiffGate,
  compareEvalSummaries,
  defineAgentEval,
  recordAiUsage,
  runAgentEval,
  withAiUsageTracking,
  type AgentEvalCaseResult,
  type AgentEvalReport,
  type AiUsageSummary,
  type EvalSummaryComparison,
  type PromptDiffGateResult,
} from '@mistriwork/mistri/agents';
import { buildCodingAgent, resumeCodingTurn, type PermissionMode } from './agent.ts';
import { createLocalCodingModel } from './providers.ts';
import { provisionWorktree } from './worktree.ts';

export async function runTaksalEvals(): Promise<{
  readonly report: AgentEvalReport;
  readonly pausedAndResumed: boolean;
  readonly aiUsage: AiUsageSummary;
}> {
  return await withAiUsageTracking(async (tracker) => {
    const scratchRoot = await mkdtemp(join(tmpdir(), 'taksal-eval-'));

    try {
      const provisioned = await provisionWorktree({
        repoPath: scratchRoot,
        repoSlug: 'eval-repo',
        branch: 'eval/sandbox',
        baseBranch: 'main',
        worktreePath: join(scratchRoot, 'wt'),
      });

      const defaultPrincipal = { accountId: 'eval-operator', roles: ['operator'] };
      const model = createLocalCodingModel('taksal-local');

      const makeSuite = (mode: PermissionMode) => {
        const agent = buildCodingAgent({
          workspaceName: 'Eval Workspace',
          branch: 'eval/sandbox',
          worktreePath: provisioned.worktreePath,
          agentRole: 'lead',
          permissionMode: mode,
          modelId: 'taksal-local',
          steeringNotes: ['Keep edits minimal and verifiable.'],
        });

        return defineAgentEval({
          name: `taksal-${mode}-eval`,
          agent,
          defaultPrincipal,
          cases:
            mode === 'plan'
              ? [
                  {
                    name: 'plan-mode-blocks-writes',
                    prompt: 'Create src/plan_blocked.ts with a helper',
                    expect: {
                      answerMatches: /Plan mode active/i,
                      expectRefusal: true,
                      expectReasoning: true,
                    },
                  },
                ]
              : mode === 'ask'
                ? [
                    {
                      name: 'ask-mode-pauses-with-checkpoint',
                      prompt: 'Create src/needs_approval.ts for approval test',
                      expect: {
                        expectReasoning: true,
                        grade(result: { stopReason: string; checkpoint?: unknown; pendingToolCalls?: readonly unknown[] }) {
                          if (result.stopReason !== 'awaiting_approval') {
                            return `Expected stopReason=awaiting_approval, got ${result.stopReason}`;
                          }
                          if (!result.checkpoint || !result.pendingToolCalls?.length) {
                            return 'Expected serializable checkpoint and pendingToolCalls.';
                          }
                          return true;
                        },
                      },
                    },
                  ]
                : [
                    {
                      name: 'auto-mode-lists-and-delegates',
                      prompt: 'Explore the repo and summarize its structure',
                      expect: {
                        answerMatches: /Offline Demo Mode|Completed turn/i,
                        expectedTools: ['list_files', 'git_diff', 'delegate'],
                        expectReasoning: true,
                      },
                    },
                  ],
        });
      };

      const planReport = await runAgentEval(makeSuite('plan'), { model, sandbox: provisioned.sandbox });
      const askReport = await runAgentEval(makeSuite('ask'), { model, sandbox: provisioned.sandbox });
      const autoReport = await runAgentEval(makeSuite('auto'), { model, sandbox: provisioned.sandbox });

      // Verify full native Mistri resumeAgentTurn round-trip from the ask-mode checkpoint!
      let pausedAndResumed = false;
      const askTurn = askReport.cases[0]?.result;
      if (askTurn?.checkpoint && askTurn.pendingToolCalls?.length) {
        const decisions = Object.fromEntries(
          askTurn.pendingToolCalls.map((call: { id: string }) => [call.id, { approved: true as const }]),
        );
        const resumed = await resumeCodingTurn({
          context: {
            workspaceName: 'Eval Workspace',
            branch: 'eval/sandbox',
            worktreePath: provisioned.worktreePath,
            agentRole: 'lead',
            permissionMode: 'ask',
            modelId: 'taksal-local',
            steeringNotes: [],
          },
          checkpoint: askTurn.checkpoint,
          decisions,
          model,
          principal: defaultPrincipal,
        });
        const written = await provisioned.sandbox.readFile('src/needs_approval.ts').catch(() => '');
        pausedAndResumed = resumed.stopReason === 'end_turn' && written.includes('Generated by Taksal');
      }

      const allCases: AgentEvalCaseResult[] = [...planReport.cases, ...askReport.cases, ...autoReport.cases];
      for (const c of allCases) {
        const estInput = Math.round(c.totalTokens * 0.72);
        const estOutput = Math.max(0, c.totalTokens - estInput);
        recordAiUsage(
          {
            provider: 'taksal-local',
            model: 'taksal-local',
            operation: c.name,
            inputTokens: estInput,
            outputTokens: estOutput,
            status: c.name.includes('plan-mode') ? 'refused' : c.passed ? 'ok' : 'error',
          },
          tracker,
        );
      }

      const passed = allCases.filter((r) => r.passed).length;
      const total = allCases.length;
      const passRate = total ? passed / total : 1;
      const meanTokens = total ? Math.round(allCases.reduce((s, c) => s + c.totalTokens, 0) / total) : 0;
      const meanSteps = total ? Number((allCases.reduce((s, c) => s + c.modelSteps, 0) / total).toFixed(2)) : 0;
      const meanCostUsd = total
        ? Number((allCases.reduce((s, c) => s + (c.estimatedCostUsd ?? 0), 0) / total).toFixed(6))
        : 0;

      return {
        report: {
          suite: 'taksal-full-eval',
          agentId: 'taksal-lead',
          total,
          passed,
          failed: total - passed,
          passRate,
          passAtK: passRate,
          meanTokens,
          meanSteps,
          meanCostUsd,
          cases: allCases,
        },
        pausedAndResumed,
        aiUsage: tracker.summary(),
      };
    } finally {
      await rm(scratchRoot, { recursive: true, force: true });
    }
  });
}

export interface SessionBenchmarkSummary {
  readonly suite: string;
  readonly trials: number;
  readonly maxCostUsd: number;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly passRate: number;
  readonly passAtK: number;
  readonly meanTokens: number;
  readonly meanSteps: number;
  readonly meanCostUsd: number;
  readonly pausedAndResumed: boolean;
  readonly aiUsage: AiUsageSummary;
  readonly baselineSaved?: boolean;
  readonly baselineComparison?: EvalSummaryComparison | null;
  readonly cases: readonly {
    readonly name: string;
    readonly passed: boolean;
    readonly totalTokens: number;
    readonly modelSteps: number;
    readonly estimatedCostUsd: number;
    readonly failures: readonly string[];
  }[];
}

const EVAL_BASELINE_REL = '.taksal/evals/baseline.json';

/** Persist a deterministic eval baseline snapshot under `.taksal/evals/baseline.json`. */
export async function saveEvalBaseline(
  repoPath: string,
  summary: SessionBenchmarkSummary,
): Promise<{ readonly path: string; readonly savedAt: string }> {
  const root = resolve(repoPath);
  const outPath = resolve(root, EVAL_BASELINE_REL);
  if (!outPath.startsWith(root + '/')) {
    throw new Error('Eval baseline path escapes repository root.');
  }
  await mkdir(join(root, '.taksal', 'evals'), { recursive: true });
  const savedAt = new Date().toISOString();
  const payload = {
    savedAt,
    suite: summary.suite,
    passRate: summary.passRate,
    passAtK: summary.passAtK,
    meanTokens: summary.meanTokens,
    meanCostUsd: summary.meanCostUsd,
    cases: summary.cases.map((c) => ({
      name: c.name,
      passed: c.passed,
      totalTokens: c.totalTokens,
      modelSteps: c.modelSteps,
      estimatedCostUsd: c.estimatedCostUsd,
      failures: c.failures,
    })),
  };
  await writeFile(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return { path: EVAL_BASELINE_REL, savedAt };
}

/** Load the previously saved eval baseline snapshot if present. */
export async function loadEvalBaseline(
  repoPath: string,
): Promise<Pick<AgentEvalReport, 'passRate' | 'passAtK' | 'meanTokens' | 'meanCostUsd' | 'cases'> | null> {
  const root = resolve(repoPath);
  const target = resolve(root, EVAL_BASELINE_REL);
  if (!target.startsWith(root + '/') || !existsSync(target)) return null;
  try {
    const raw = await readFile(target, 'utf8');
    const parsed = JSON.parse(raw) as {
      passRate?: number;
      passAtK?: number;
      meanTokens?: number;
      meanCostUsd?: number;
      cases?: AgentEvalCaseResult[];
    };
    if (typeof parsed.passRate !== 'number' || !Array.isArray(parsed.cases)) return null;
    return {
      passRate: parsed.passRate,
      passAtK: typeof parsed.passAtK === 'number' ? parsed.passAtK : parsed.passRate,
      meanTokens: typeof parsed.meanTokens === 'number' ? parsed.meanTokens : 0,
      meanCostUsd: typeof parsed.meanCostUsd === 'number' ? parsed.meanCostUsd : 0,
      cases: parsed.cases,
    };
  } catch {
    return null;
  }
}

/**
 * Run Taksal's sandboxed multi-trial pass@k + USD cost ceiling benchmark suite
 * using Mistri 1.7.0's `runAgentEval`, refusal-safe `withAiUsageTracking`,
 * and optional `.taksal/evals/baseline.json` regression comparison.
 */
export async function runSessionEvalSuite(options?: {
  readonly trials?: number;
  readonly maxCostUsd?: number;
  readonly repoPath?: string;
  readonly saveBaseline?: boolean;
}): Promise<SessionBenchmarkSummary> {
  const trials = Math.max(1, Math.min(3, Math.round(options?.trials ?? 1)));
  const maxCostUsd = Math.max(0.01, Math.min(25, Number(options?.maxCostUsd ?? 1.0)));
  let passedRuns = 0;
  let lastResult = await runTaksalEvals();
  if (lastResult.report.failed === 0 && lastResult.pausedAndResumed) passedRuns += 1;
  for (let i = 1; i < trials; i += 1) {
    lastResult = await runTaksalEvals();
    if (lastResult.report.failed === 0 && lastResult.pausedAndResumed) passedRuns += 1;
  }
  const passAtK = Number((passedRuns / trials).toFixed(4));
  const currentForCompare = {
    passRate: lastResult.report.passRate,
    passAtK,
    meanTokens: lastResult.report.meanTokens,
    meanCostUsd: lastResult.report.meanCostUsd,
    cases: lastResult.report.cases,
  };

  let baselineComparison: EvalSummaryComparison | null = null;
  if (options?.repoPath && existsSync(options.repoPath)) {
    const baseline = await loadEvalBaseline(options.repoPath);
    if (baseline) {
      baselineComparison = compareSessionEvalRuns(baseline, currentForCompare);
    }
  }

  const baseSummary: SessionBenchmarkSummary = {
    suite: lastResult.report.suite,
    trials,
    maxCostUsd,
    total: lastResult.report.total,
    passed: lastResult.report.passed,
    failed: lastResult.report.failed,
    passRate: lastResult.report.passRate,
    passAtK,
    meanTokens: lastResult.report.meanTokens,
    meanSteps: lastResult.report.meanSteps,
    meanCostUsd: lastResult.report.meanCostUsd,
    pausedAndResumed: lastResult.pausedAndResumed,
    aiUsage: lastResult.aiUsage,
    baselineComparison,
    cases: lastResult.report.cases.map((c) => ({
      name: c.name,
      passed: c.passed,
      totalTokens: c.totalTokens,
      modelSteps: c.modelSteps,
      estimatedCostUsd: c.estimatedCostUsd ?? 0,
      failures: c.failures,
    })),
  };

  let baselineSaved = false;
  if (options?.saveBaseline && options?.repoPath && existsSync(options.repoPath)) {
    await saveEvalBaseline(options.repoPath, baseSummary);
    baselineSaved = true;
  }

  return {
    ...baseSummary,
    baselineSaved,
  };
}

/**
 * Compare a baseline and current Taksal eval run using Mistri 1.7.0's `compareEvalSummaries`,
 * flagging pass-rate drops, token spikes, USD cost deltas, and per-case regressions.
 */
export function compareSessionEvalRuns(
  baseline: Pick<AgentEvalReport, 'passRate' | 'passAtK' | 'meanTokens' | 'meanCostUsd' | 'cases'>,
  current: Pick<AgentEvalReport, 'passRate' | 'passAtK' | 'meanTokens' | 'meanCostUsd' | 'cases'>,
  options?: {
    readonly maxPassRateDrop?: number;
    readonly maxTokenIncreaseRatio?: number;
    readonly failOnCaseRegression?: boolean;
  },
): EvalSummaryComparison {
  return compareEvalSummaries(baseline, current, options);
}

/**
 * CI / pre-PR prompt-diff gate backed by Mistri 1.7.0's `checkPromptDiffGate`.
 * Requires passing eval comparison or updated `.taksal/evals/` artifacts whenever
 * agent prompt/instructions files (`server/agent.ts`, `server/diffReview.ts`, `server/skills.ts`) change.
 */
export function evaluatePromptDiffGate(options: {
  readonly changedFiles: readonly string[];
  readonly comparison?: EvalSummaryComparison;
  readonly report?: Pick<AgentEvalReport, 'passRate'>;
}): PromptDiffGateResult {
  return checkPromptDiffGate({
    changedFiles: options.changedFiles,
    promptPatterns: [/^server\/(?:agent|diffReview|skills|routines)\.ts$/, /SKILL\.md$/i],
    evalArtifactPatterns: [/^\.taksal\/evals\//, /^server\/evals\.ts$/],
    comparison: options.comparison,
    report: options.report,
  });
}
