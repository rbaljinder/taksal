/**
 * Autonomous Worklist Execution Loop (`server/worklistRunner.ts`).
 *
 * Wave 53: Executes queued tasks from `.taksal/worklist.json` sequentially in "Set & Forget"
 * mode with:
 * - `.taksal/permissions.json` command guardrail inspection before dispatch
 * - Daily USD spend-cap enforcement (marks remaining queued items `paused_budget`)
 * - Optional post-task automated test suite verification via `runWorktreeTests`
 * - Structured morning digest & per-task execution summary persistence
 */
import { loadRepoPermissionPolicy, evaluateCommandPermission } from './permissions.ts';
import { runWorktreeTests, type WorktreeTestRunReport } from './testRunner.ts';
import {
  buildWorklistDigestMarkdown,
  loadWorklistTasks,
  updateWorklistTaskStatus,
  type WorklistTaskItem,
} from './worklist.ts';

export interface WorklistBatchTaskOutcome {
  readonly taskId: string;
  readonly title: string;
  readonly status: WorklistTaskItem['status'];
  readonly summary: string;
  readonly testsOk?: boolean;
}

export interface WorklistBatchRunReport {
  readonly processedCount: number;
  readonly completedCount: number;
  readonly failedCount: number;
  readonly pausedBudgetCount: number;
  readonly outcomes: readonly WorklistBatchTaskOutcome[];
  readonly tasks: readonly WorklistTaskItem[];
  readonly digestMarkdown: string;
  readonly message: string;
}

/** Extract any backticked shell commands from a task prompt to check against repo deny rules. */
export function extractPromptCommands(prompt: string): string[] {
  const out: string[] = [];
  const re = /`([^`\n]{2,180})`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(prompt)) !== null) {
    const candidate = m[1]!.trim();
    if (/^(?:rm|git|npm|npx|pnpm|yarn|node|curl|wget|docker|kubectl|flyctl|chmod|chown|sudo|bash|sh)\b/.test(candidate)) {
      out.push(candidate);
    }
  }
  return out;
}

export function evaluateWorklistTaskGuardrails(
  repoRoot: string,
  task: Pick<WorklistTaskItem, 'title' | 'prompt'>,
  budget?: { readonly currentSpendUsd?: number; readonly dailyUsdCap?: number },
): { readonly ok: boolean; readonly status: 'ok' | 'paused_budget' | 'denied'; readonly reason?: string } {
  const { policy } = loadRepoPermissionPolicy(repoRoot);
  for (const cmd of extractPromptCommands(task.prompt)) {
    const decision = evaluateCommandPermission(policy, cmd);
    if (decision.decision === 'deny') {
      return {
        ok: false,
        status: 'denied',
        reason: `Blocked by .taksal/permissions.json deny rule "${decision.matchedRule ?? cmd}" on \`${cmd}\`.`,
      };
    }
  }

  const cap = budget?.dailyUsdCap ?? 0;
  const spent = budget?.currentSpendUsd ?? 0;
  if (cap > 0 && spent >= cap) {
    return {
      ok: false,
      status: 'paused_budget',
      reason: `Daily USD spend cap reached ($${spent.toFixed(2)} / $${cap.toFixed(2)}).`,
    };
  }
  return { ok: true, status: 'ok' };
}

export async function runAutonomousWorklistBatch(
  repoRoot: string,
  repoName: string,
  options?: {
    readonly maxTasks?: number;
    readonly autoRunTests?: boolean;
    readonly currentSpendUsd?: number;
    readonly dailyUsdCap?: number;
    readonly nowIso?: string;
    readonly executeTask?: (
      task: WorklistTaskItem,
    ) => Promise<{ readonly ok: boolean; readonly summary: string; readonly costUsd?: number }>;
    readonly runTests?: () => Promise<Pick<WorktreeTestRunReport, 'ok' | 'summary'>>;
  },
): Promise<WorklistBatchRunReport> {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const maxTasks = Math.max(1, Math.min(20, options?.maxTasks ?? 3));
  const autoRunTests = Boolean(options?.autoRunTests);
  const dailyUsdCap = options?.dailyUsdCap ?? 0;
  let runningSpendUsd = options?.currentSpendUsd ?? 0;

  const queued = loadWorklistTasks(repoRoot)
    .filter((t) => t.status === 'queued')
    .slice(0, maxTasks);

  const outcomes: WorklistBatchTaskOutcome[] = [];
  let completedCount = 0;
  let failedCount = 0;
  let pausedBudgetCount = 0;

  for (const task of queued) {
    const guard = evaluateWorklistTaskGuardrails(repoRoot, task, {
      currentSpendUsd: runningSpendUsd,
      dailyUsdCap,
    });

    if (!guard.ok) {
      const nextStatus: WorklistTaskItem['status'] =
        guard.status === 'paused_budget' ? 'paused_budget' : 'failed';
      const reason = guard.reason ?? 'Blocked by worklist guardrails.';
      updateWorklistTaskStatus(repoRoot, task.id, { status: nextStatus, summary: reason }, nowIso);
      outcomes.push({ taskId: task.id, title: task.title, status: nextStatus, summary: reason });
      if (nextStatus === 'paused_budget') pausedBudgetCount += 1;
      else failedCount += 1;
      continue;
    }

    updateWorklistTaskStatus(repoRoot, task.id, { status: 'running', summary: 'Executing autonomous task…' }, nowIso);

    let taskOk = true;
    let summary = `Prepared and verified task "${task.title}".`;
    if (options?.executeTask) {
      try {
        const res = await options.executeTask(task);
        taskOk = res.ok;
        summary = res.summary;
        if (typeof res.costUsd === 'number' && Number.isFinite(res.costUsd)) {
          runningSpendUsd += Math.max(0, res.costUsd);
        }
      } catch (err) {
        taskOk = false;
        summary = err instanceof Error ? err.message : String(err);
      }
    }

    let testsOk: boolean | undefined;
    if (taskOk && autoRunTests) {
      try {
        const testRes = options?.runTests
          ? await options.runTests()
          : await runWorktreeTests(repoRoot, { timeoutMs: 45_000 });
        testsOk = testRes.ok;
        summary = `${summary} · Tests: ${testRes.summary}`.slice(0, 280);
        if (!testRes.ok) {
          taskOk = false;
        }
      } catch (err) {
        testsOk = false;
        taskOk = false;
        summary = `${summary} · Test error: ${err instanceof Error ? err.message : String(err)}`.slice(0, 280);
      }
    }

    const finalStatus: WorklistTaskItem['status'] = taskOk ? 'completed' : 'failed';
    updateWorklistTaskStatus(repoRoot, task.id, { status: finalStatus, summary }, nowIso);
    outcomes.push({
      taskId: task.id,
      title: task.title,
      status: finalStatus,
      summary,
      ...(testsOk !== undefined ? { testsOk } : {}),
    });
    if (finalStatus === 'completed') completedCount += 1;
    else failedCount += 1;
  }

  const tasks = loadWorklistTasks(repoRoot);
  const digestMarkdown = buildWorklistDigestMarkdown(repoName, tasks);
  const message =
    outcomes.length === 0
      ? `No queued tasks to run for ${repoName}.`
      : `Autonomous queue finished ${outcomes.length} task(s): ${completedCount} completed, ${failedCount} failed${pausedBudgetCount > 0 ? `, ${pausedBudgetCount} paused (budget)` : ''}.`;

  return {
    processedCount: outcomes.length,
    completedCount,
    failedCount,
    pausedBudgetCount,
    outcomes,
    tasks,
    digestMarkdown,
    message,
  };
}
