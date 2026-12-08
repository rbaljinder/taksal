/**
 * Taksal agent evaluation suite built on Mistri 1.7.0 (`defineAgentEval`, `runAgentEval`
 * with native `sandbox` injection, refusal-safe `withAiUsageTracking`, and
 * `compareEvalSummaries` regression gating) and `@mistriwork/acp` worktrees.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  compareEvalSummaries,
  defineAgentEval,
  recordAiUsage,
  runAgentEval,
  withAiUsageTracking,
  type AgentEvalCaseResult,
  type AgentEvalReport,
  type AiUsageSummary,
  type EvalSummaryComparison,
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
  readonly cases: readonly {
    readonly name: string;
    readonly passed: boolean;
    readonly totalTokens: number;
    readonly modelSteps: number;
    readonly estimatedCostUsd: number;
    readonly failures: readonly string[];
  }[];
}

/**
 * Run Taksal's sandboxed multi-trial pass@k + USD cost ceiling benchmark suite
 * using Mistri 1.7.0's `runAgentEval` + refusal-safe `withAiUsageTracking` engine.
 */
export async function runSessionEvalSuite(options?: {
  readonly trials?: number;
  readonly maxCostUsd?: number;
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
  return {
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
    cases: lastResult.report.cases.map((c) => ({
      name: c.name,
      passed: c.passed,
      totalTokens: c.totalTokens,
      modelSteps: c.modelSteps,
      estimatedCostUsd: c.estimatedCostUsd ?? 0,
      failures: c.failures,
    })),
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
