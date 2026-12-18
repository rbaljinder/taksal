/**
 * Taksal Native Background Autonomy Scheduler (`jobs.ts`, Mistri 1.15.11 `defineJobs`).
 *
 * Schedules non-overlapping durable sweeps inside the Mistri server host:
 * - `routine_sweep` (every 5 minutes): executes due cron routines cleanly.
 * - `pr_autopilot_sweep` (every 15 minutes): evaluates open PRs for failing CI or unresolved threads.
 * - `connector_sync_sweep` (every 30 minutes): keeps enabled Jira/Confluence/Slack/Teams connectors fresh.
 */
import { defineJob, defineJobs } from '@mistriwork/mistri/jobs';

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
