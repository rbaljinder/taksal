/**
 * Wave 64 Modular Command (`server/commands/wave64Commands.ts`):
 * - `manageAutoFixAndRunners`: manages PR Review-Comment Auto-Fixer ("Bugbot" Loop)
 *   plans/history (`.taksal/pr-autofix.json`) and Remote SSH/VM Execution Runners
 *   (`.taksal/runners.json`) + Docker sandbox status.
 */
import {
  bool,
  defineCommand,
  field,
  int,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import { probeDockerSandbox } from '../dockerSandbox.ts';
import {
  buildPrAutoFixPlan,
  loadPrAutoFixHistory,
  recordPrAutoFixRun,
  type PrReviewThreadInput,
} from '../prAutoFixer.ts';
import {
  loadRemoteRunners,
  probeRemoteRunner,
  removeRemoteRunner,
  runOnRemoteRunner,
  upsertRemoteRunner,
} from '../remoteRunner.ts';
import { home } from './shared.ts';

export const manageAutoFixAndRunners = defineCommand({
  source: home,
  target: 'repository',
  read: ['repository'],
  write: [],
  input: {
    action: field.choice([
      'snapshot',
      'save_runner',
      'remove_runner',
      'probe_runner',
      'run_remote',
      'plan_pr_autofix',
      'record_pr_autofix',
    ] as const),
    runner_name: field.text({ max: 64, optional: true }),
    host: field.text({ max: 140, optional: true }),
    ssh_user: field.text({ max: 64, optional: true }),
    port: field.int({ optional: true }),
    remote_workdir: field.text({ max: 220, optional: true }),
    identity_file: field.text({ max: 260, optional: true }),
    sync_method: field.choice(['git-push', 'rsync'] as const, { optional: true }),
    command: field.text({ max: 400, optional: true }),
    dry_run: field.bool({ optional: true }),
    pr_number: field.int({ optional: true }),
    repo_slug: field.text({ max: 140, optional: true }),
    threads_json: field.text({ max: 32_000, optional: true }),
    commit_sha: field.text({ max: 64, optional: true }),
    tests_passed: field.bool({ optional: true }),
    summary: field.text({ max: 320, optional: true }),
  },
  output: shape({
    ok: bool(),
    runners_json: text({ max: 16_000 }),
    docker_json: text({ max: 4_000 }),
    probe_json: text({ max: 4_000 }),
    exec_json: text({ max: 16_000 }),
    autofix_plan_json: text({ max: 24_000 }),
    autofix_history_json: text({ max: 16_000 }),
    count: int(),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const repoPath = record.local_path;
    const dockerProbe = probeDockerSandbox();
    let ok = true;
    let probeJson = 'null';
    let execJson = 'null';
    let autofixPlanJson = 'null';
    let message = 'Loaded remote runners & PR auto-fix ledger.';

    if (input.action === 'save_runner') {
      const name = (input.runner_name ?? '').trim();
      const host = (input.host ?? '').trim();
      const dir = (input.remote_workdir ?? '').trim();
      if (!name || !host || !dir) refuse('runner_name, host, and remote_workdir are required.');
      try {
        const res = upsertRemoteRunner(repoPath, {
          name,
          host,
          user: input.ssh_user?.trim() || 'ubuntu',
          port: input.port ?? 22,
          remoteWorkdir: dir,
          identityFile: input.identity_file?.trim() || undefined,
          syncMethod: input.sync_method ?? 'git-push',
        });
        message = `Saved remote SSH runner "${res.saved.name}" (${res.saved.user}@${res.saved.host}:${res.saved.port}).`;
      } catch (err) {
        refuse(err instanceof Error ? err.message : String(err));
      }
    } else if (input.action === 'remove_runner') {
      const name = (input.runner_name ?? '').trim();
      if (!name) refuse('runner_name is required.');
      const res = removeRemoteRunner(repoPath, name);
      message = res.removed ? `Removed remote runner "${name}".` : `Runner "${name}" not found.`;
    } else if (input.action === 'probe_runner') {
      const name = (input.runner_name ?? '').trim();
      const runner = loadRemoteRunners(repoPath).find((r) => r.name === name);
      if (!runner) refuse(`Runner "${name}" not found in .taksal/runners.json.`);
      const probe = probeRemoteRunner(runner);
      ok = probe.reachable;
      probeJson = JSON.stringify(probe);
      message = probe.note;
    } else if (input.action === 'run_remote') {
      const name = (input.runner_name ?? '').trim();
      const cmd = (input.command ?? '').trim();
      const runner = loadRemoteRunners(repoPath).find((r) => r.name === name);
      if (!runner) refuse(`Runner "${name}" not found in .taksal/runners.json.`);
      if (!cmd) refuse('command is required for run_remote.');
      const exec = await runOnRemoteRunner(runner, cmd, { dryRun: input.dry_run !== false });
      ok = exec.ok;
      execJson = JSON.stringify(exec);
      message = exec.dryRun
        ? `Prepared SSH command for runner "${runner.name}".`
        : exec.ok
          ? `Remote runner "${runner.name}" exited 0 in ${exec.durationMs}ms.`
          : `Remote runner "${runner.name}" exited ${exec.exitCode}.`;
    } else if (input.action === 'plan_pr_autofix') {
      const prNum = Number(input.pr_number ?? 0);
      if (prNum <= 0) refuse('pr_number is required for plan_pr_autofix.');
      let threads: PrReviewThreadInput[] = [];
      if (input.threads_json?.trim()) {
        try {
          const parsed = JSON.parse(input.threads_json) as PrReviewThreadInput[];
          if (Array.isArray(parsed)) threads = parsed;
        } catch {
          refuse('threads_json must be valid JSON.');
        }
      }
      const plan = buildPrAutoFixPlan({
        prNumber: prNum,
        repoSlug: input.repo_slug?.trim() || record.slug,
        threads,
      });
      autofixPlanJson = JSON.stringify(plan);
      message = `PR #${prNum}: ${plan.actionableCount} actionable fix thread(s), ${plan.skippedQuestionsCount} question(s) skipped.`;
    } else if (input.action === 'record_pr_autofix') {
      const prNum = Number(input.pr_number ?? 0);
      if (prNum <= 0) refuse('pr_number is required for record_pr_autofix.');
      const res = recordPrAutoFixRun(repoPath, {
        prNumber: prNum,
        repoSlug: input.repo_slug?.trim() || record.slug,
        threadsAddressed: Math.max(0, Number(input.port ?? 1)),
        ...(input.commit_sha?.trim() ? { commitSha: input.commit_sha.trim() } : {}),
        testsPassed: input.tests_passed !== false,
        summary: input.summary?.trim() || `Auto-fixed review threads on PR #${prNum}.`,
      });
      message = `Recorded Bugbot auto-fix run ${res.created.id} for PR #${prNum}.`;
    }

    const runners = loadRemoteRunners(repoPath);
    const history = loadPrAutoFixHistory(repoPath);
    const { probeOsSandbox } = await import('../osSandbox.ts');
    const osSandbox = probeOsSandbox();
    return {
      ok,
      runners_json: JSON.stringify(runners),
      docker_json: JSON.stringify({ ...dockerProbe, osSandbox }),
      probe_json: probeJson,
      exec_json: execJson,
      autofix_plan_json: autofixPlanJson,
      autofix_history_json: JSON.stringify(history),
      count: runners.length,
      message,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});
