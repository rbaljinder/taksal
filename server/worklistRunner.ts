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
import { probeDockerSandbox, runInDockerSandbox } from './dockerSandbox.ts';
import { probeOsSandbox, runInOsSandbox } from './osSandbox.ts';
import { loadRemoteRunners, runOnRemoteRunner } from './remoteRunner.ts';
import {
  buildFixFailingTestPrompt,
  detectWorkspaceTestRunner,
  runWorktreeTests,
  type WorktreeTestRunReport,
} from './testRunner.ts';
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
  readonly attempts: number;
  readonly branch?: string;
  readonly prUrl?: string;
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

/** Build a clean git branch slug for an autonomous worklist task. */
export function buildWorklistBranchName(task: Pick<WorklistTaskItem, 'id' | 'title' | 'branch'>): string {
  if (task.branch?.trim()) return task.branch.trim().slice(0, 96);
  const slug = task.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'task';
  return `taksal/${slug}-${task.id.slice(-4)}`;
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
    readonly maxTestRetries?: number;
    readonly sandboxMode?: 'host' | 'os' | 'docker' | 'ssh';
    readonly dockerImage?: string;
    readonly dockerNetworkMode?: 'none' | 'bridge';
    readonly remoteRunnerName?: string;
    readonly currentSpendUsd?: number;
    readonly dailyUsdCap?: number;
    readonly nowIso?: string;
    readonly executeTask?: (
      task: WorklistTaskItem,
      ctx: { readonly attempt: number; readonly branch: string; readonly retryFixPrompt?: string },
    ) => Promise<{ readonly ok: boolean; readonly summary: string; readonly costUsd?: number; readonly sessionId?: number }>;
    readonly runTests?: (
      ctx: { readonly attempt: number; readonly branch: string },
    ) => Promise<Pick<WorktreeTestRunReport, 'ok' | 'summary'> & { readonly command?: string; readonly failureExcerpt?: string }>;
    readonly onCreateDraftPr?: (
      task: WorklistTaskItem,
      ctx: { readonly branch: string; readonly summary: string; readonly testsSummary?: string },
    ) => Promise<{ readonly prUrl?: string; readonly note?: string }>;
  },
): Promise<WorklistBatchRunReport> {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const maxTasks = Math.max(1, Math.min(20, options?.maxTasks ?? 3));
  const autoRunTests = Boolean(options?.autoRunTests);
  const maxTestRetries = Math.max(0, Math.min(3, options?.maxTestRetries ?? 1));
  const sandboxMode =
    options?.sandboxMode === 'docker'
      ? 'docker'
      : options?.sandboxMode === 'ssh'
        ? 'ssh'
        : options?.sandboxMode === 'os'
          ? 'os'
          : 'host';
  const dockerProbe = sandboxMode === 'docker' ? probeDockerSandbox() : null;
  const osSandboxProbe = sandboxMode === 'os' ? probeOsSandbox() : null;
  const remoteRunner =
    sandboxMode === 'ssh'
      ? loadRemoteRunners(repoRoot).find(
          (r) => r.enabled && (!options?.remoteRunnerName || r.name === options.remoteRunnerName),
        ) ?? null
      : null;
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
    const branch = buildWorklistBranchName(task);
    const guard = evaluateWorklistTaskGuardrails(repoRoot, task, {
      currentSpendUsd: runningSpendUsd,
      dailyUsdCap,
    });

    if (!guard.ok) {
      const nextStatus: WorklistTaskItem['status'] =
        guard.status === 'paused_budget' ? 'paused_budget' : 'failed';
      const reason = guard.reason ?? 'Blocked by worklist guardrails.';
      updateWorklistTaskStatus(repoRoot, task.id, { status: nextStatus, branch, summary: reason }, nowIso);
      outcomes.push({ taskId: task.id, title: task.title, status: nextStatus, attempts: 0, branch, summary: reason });
      if (nextStatus === 'paused_budget') pausedBudgetCount += 1;
      else failedCount += 1;
      continue;
    }

    updateWorklistTaskStatus(repoRoot, task.id, { status: 'running', branch, summary: `Running on ${branch}…` }, nowIso);

    let taskOk = true;
    let summary = `Prepared and verified task "${task.title}".`;
    let sessionId: number | undefined;
    let testsOk: boolean | undefined;
    let lastTestsSummary: string | undefined;
    let attempts = 0;
    let retryFixPrompt: string | undefined;

    const totalAttempts = autoRunTests && options?.executeTask ? 1 + maxTestRetries : 1;
    for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
      attempts = attempt;
      if (options?.executeTask) {
        try {
          const res = await options.executeTask(task, { attempt, branch, retryFixPrompt });
          taskOk = res.ok;
          summary = res.summary;
          if (res.sessionId) sessionId = res.sessionId;
          if (typeof res.costUsd === 'number' && Number.isFinite(res.costUsd)) {
            runningSpendUsd += Math.max(0, res.costUsd);
          }
        } catch (err) {
          taskOk = false;
          summary = err instanceof Error ? err.message : String(err);
        }
      }
      if (!taskOk) break;

      if (autoRunTests) {
        try {
          let testRes: Pick<WorktreeTestRunReport, 'ok' | 'summary'> & {
            readonly command?: string;
            readonly failureExcerpt?: string;
          };
          if (options?.runTests) {
            testRes = await options.runTests({ attempt, branch });
          } else if (sandboxMode === 'ssh' && remoteRunner) {
            const detected = detectWorkspaceTestRunner(repoRoot);
            const testCmd = [detected.cmd, ...detected.baseArgs].join(' ');
            const sshRes = await runOnRemoteRunner(remoteRunner, testCmd, { timeoutMs: 45_000 });
            testRes = {
              ok: sshRes.ok,
              command: testCmd,
              summary: sshRes.ok
                ? `SSH (${remoteRunner.name}) passed in ${sshRes.durationMs}ms`
                : `SSH (${remoteRunner.name}) exited ${sshRes.exitCode}`,
              failureExcerpt: (sshRes.stderr || sshRes.stdout).slice(0, 1200),
            };
          } else if (sandboxMode === 'os' && osSandboxProbe?.available) {
            const detected = detectWorkspaceTestRunner(repoRoot);
            const testCmd = [detected.cmd, ...detected.baseArgs].join(' ');
            const osRes = await runInOsSandbox({
              worktreePath: repoRoot,
              command: testCmd,
              networkMode: 'none',
              timeoutMs: 45_000,
            });
            testRes = {
              ok: osRes.ok,
              command: testCmd,
              summary: osRes.ok
                ? `OS Sandbox (${osRes.engine}) passed in ${osRes.durationMs}ms`
                : `OS Sandbox (${osRes.engine}) exited ${osRes.exitCode}`,
              failureExcerpt: (osRes.stderr || osRes.stdout).slice(0, 1200),
            };
          } else if (sandboxMode === 'docker' && dockerProbe?.daemonReachable) {
            const detected = detectWorkspaceTestRunner(repoRoot);
            const testCmd = [detected.cmd, ...detected.baseArgs].join(' ');
            const dockerRes = await runInDockerSandbox({
              worktreePath: repoRoot,
              command: testCmd,
              image: options?.dockerImage,
              networkMode: options?.dockerNetworkMode ?? 'none',
              timeoutMs: 45_000,
            });
            testRes = {
              ok: dockerRes.ok,
              command: testCmd,
              summary: dockerRes.ok
                ? `Docker (${dockerRes.image}) passed in ${dockerRes.durationMs}ms`
                : `Docker (${dockerRes.image}) exited ${dockerRes.exitCode}`,
              failureExcerpt: (dockerRes.stderr || dockerRes.stdout).slice(0, 1200),
            };
          } else {
            testRes = await runWorktreeTests(repoRoot, { timeoutMs: 45_000 });
          }
          testsOk = testRes.ok;
          lastTestsSummary = testRes.summary;
          if (testRes.ok) {
            summary = `${summary} · Tests: ${testRes.summary}${attempt > 1 ? ` (fixed on attempt ${attempt})` : ''}`.slice(0, 280);
            break;
          }
          if (attempt < totalAttempts && options?.executeTask) {
            // Check budget before retrying a fix turn
            if (dailyUsdCap > 0 && runningSpendUsd >= dailyUsdCap) {
              taskOk = false;
              summary = `${summary} · Tests failed & daily USD cap reached before retry.`.slice(0, 280);
              break;
            }
            retryFixPrompt = buildFixFailingTestPrompt({
              command: testRes.command ?? 'npm test',
              failureExcerpt: testRes.failureExcerpt ?? testRes.summary,
            });
            continue;
          }
          taskOk = false;
          summary = `${summary} · Tests failed: ${testRes.summary}`.slice(0, 280);
        } catch (err) {
          testsOk = false;
          taskOk = false;
          summary = `${summary} · Test error: ${err instanceof Error ? err.message : String(err)}`.slice(0, 280);
          break;
        }
      }
    }

    let prUrl: string | undefined;
    if (taskOk && options?.onCreateDraftPr) {
      try {
        const prRes = await options.onCreateDraftPr(task, {
          branch,
          summary,
          testsSummary: lastTestsSummary,
        });
        if (prRes.prUrl) {
          prUrl = prRes.prUrl;
          summary = `${summary} · Draft PR: ${prUrl}`.slice(0, 280);
        }
      } catch (err) {
        summary = `${summary} · PR skipped: ${err instanceof Error ? err.message : String(err)}`.slice(0, 280);
      }
    }

    const finalStatus: WorklistTaskItem['status'] = taskOk ? 'completed' : 'failed';
    updateWorklistTaskStatus(
      repoRoot,
      task.id,
      {
        status: finalStatus,
        branch,
        ...(sessionId ? { sessionId } : {}),
        ...(prUrl ? { prUrl } : {}),
        attempts,
        summary,
      },
      nowIso,
    );
    outcomes.push({
      taskId: task.id,
      title: task.title,
      status: finalStatus,
      attempts,
      branch,
      ...(prUrl ? { prUrl } : {}),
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
