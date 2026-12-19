/**
 * Taksal Native Background Autonomy Scheduler & Durable Workflows
 * (`jobs.ts`, Mistri 1.16.0 `defineJobs` + `defineWorkflow` + `w.waitForApproval()`).
 *
 * Schedules non-overlapping durable sweeps inside the Mistri server host:
 * - `routine_sweep` (every 5 minutes): executes due cron routines cleanly.
 * - `pr_autopilot_sweep` (every 15 minutes): evaluates open PRs for failing CI or unresolved threads.
 * - `connector_sync_sweep` (every 30 minutes): keeps enabled Jira/Confluence/Slack/Teams connectors fresh.
 *
 * Plus Mistri 1.16.0 durable human-in-the-loop workflows:
 * - `pr_ci_healing_workflow`: suspends durably at `w.waitForApproval()` until an operator approves
 *   autonomous PR CI remediation, surviving daemon restarts with full step replay.
 */
import { defineJob, defineJobs } from '@mistriwork/mistri/jobs';
import { defineWorkflow, defineWorkflows } from '@mistriwork/mistri/workflows';
import { PrCiAttentionEvent } from './server/events.ts';

const workflows = defineWorkflows({
  pr_ci_healing_workflow: defineWorkflow({
    version: 1,
    start: {
      event: PrCiAttentionEvent,
      key: (ev) => `${ev.repo_slug}#${ev.pr_number}`,
    },
    runAs: 'taksal-scheduler',
    async run(w, start) {
      const decision = await w.waitForApproval('approve_pr_ci_fix', {
        title: `Approve autonomous CI fix for ${start.repo_slug}#${start.pr_number}`,
        summary: start.summary,
        reviewers: ['owner', 'operator'],
        timeout: '24 hours',
      });
      if (!decision || !decision.approved) {
        return { status: 'skipped', reason: decision ? 'denied' : 'timed_out' };
      }
      await w.run('run_ci_triage_routine_after_approval', 'runBackgroundRoutineSweep', {
        input: { lookback_minutes: 15, max_per_tick: 2 },
      });
      return { status: 'dispatched', approvedBy: decision.actor };
    },
  }),
});

export default defineJobs(
  {
    routine_sweep: defineJob({
      every: '*/5 * * * *',
      runAs: 'taksal-scheduler',
      command: 'runBackgroundRoutineSweep',
      input: { lookback_minutes: 5, max_per_tick: 4 },
      leaseMs: 60_000,
      timeoutMs: 45_000,
    }),
    pr_autopilot_sweep: defineJob({
      every: '*/15 * * * *',
      runAs: 'taksal-scheduler',
      command: 'runPrAutopilotSweep',
      input: { max_per_tick: 10 },
      leaseMs: 60_000,
      timeoutMs: 45_000,
    }),
    connector_sync_sweep: defineJob({
      every: '*/30 * * * *',
      runAs: 'taksal-scheduler',
      command: 'runConnectorSyncSweep',
      input: { min_interval_minutes: 25 },
      leaseMs: 60_000,
      timeoutMs: 45_000,
    }),
  },
  {
    workflows,
    principals: {
      'taksal-scheduler': {
        roles: ['scheduler_bot'],
      },
    },
    store: {
      namespace: 'taksal_jobs',
      maxAttempts: 3,
      leaseMs: 60_000,
      maxInFlight: 1,
    },
  },
);
