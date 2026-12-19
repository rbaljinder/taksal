/**
 * Wave 95 + Wave 99 (Mistri 1.17.0 `@mistriwork/mistri/maintenance`):
 * Native Durable Workflow & Scheduled Job Inspector + Maintenance Engine
 * (`server/durableWorkflowInspector.ts`).
 *
 * Uses Mistri 1.17.0's official `@mistriwork/mistri/maintenance` APIs:
 * - `inspectWorkflows` / `inspectJobs`
 * - `cancelWorkflow` / `retryWorkflow` / `redriveJobs`
 * - `pruneJobs` / `pruneWorkflows` (bounded retention cleanup)
 * with graceful fallback if the target SQLite database has not been bootstrapped yet.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  cancelWorkflow,
  inspectJobs,
  inspectWorkflows,
  pruneJobs,
  pruneWorkflows,
  redriveJobs,
  retryWorkflow,
} from '@mistriwork/mistri/maintenance';

export const TAKSAL_JOB_POLICY = {
  namespace: 'taksal_jobs',
  maxAttempts: 3,
  leaseMs: 60_000,
  maxInFlight: 1,
} as const;

export interface RegisteredWorkflowSpec {
  readonly name: string;
  readonly version: number;
  readonly triggerEvent: string;
  readonly approvalGate: string;
  readonly runAs: string;
  readonly description: string;
}

export interface RegisteredJobSpec {
  readonly name: string;
  readonly schedule: string;
  readonly command: string;
  readonly runAs: string;
}

export interface DurableWorkflowInstanceRow {
  readonly id: string;
  readonly workflow: string;
  readonly version: number;
  readonly key: string;
  readonly state: 'running' | 'waiting' | 'completed' | 'failed' | 'diverged' | 'cancelled';
  readonly currentStep: string | null;
  readonly waitEvent: string | null;
  readonly wakeAt: string | null;
  readonly problem: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DurableJobRunRow {
  readonly id: string;
  readonly job: string;
  readonly state: string;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly lastCode: string | null;
  readonly runAt: string;
  readonly updatedAt: string;
}

export interface DurableWorkflowSnapshot {
  readonly dbPath: string;
  readonly mistriVersion: string;
  readonly storeReady: boolean;
  readonly inspectedAt: string;
  readonly registeredWorkflows: readonly RegisteredWorkflowSpec[];
  readonly registeredJobs: readonly RegisteredJobSpec[];
  readonly instances: readonly DurableWorkflowInstanceRow[];
  readonly recentJobs: readonly DurableJobRunRow[];
  readonly counts: {
    readonly running: number;
    readonly waitingApproval: number;
    readonly completed: number;
    readonly failed: number;
    readonly recentJobRuns: number;
  };
}

export interface DurableMaintenanceResult {
  readonly ok: boolean;
  readonly action: 'prune' | 'cancel' | 'retry' | 'redrive_job';
  readonly prunedJobs?: number;
  readonly prunedWorkflows?: number;
  readonly targetId?: string;
  readonly outcome?: string;
  readonly summary: string;
}

export const TAKSAL_REGISTERED_WORKFLOWS: readonly RegisteredWorkflowSpec[] = [
  {
    name: 'pr_ci_healing_workflow',
    version: 1,
    triggerEvent: 'taksal.pr_ci_attention@1',
    approvalGate: 'approve_pr_ci_fix',
    runAs: 'taksal-scheduler',
    description:
      'Suspends durably at w.waitForApproval() until an operator approves CI remediation, then dispatches triage.',
  },
];

export const TAKSAL_REGISTERED_JOBS: readonly RegisteredJobSpec[] = [
  { name: 'routine_sweep', schedule: '*/5 * * * *', command: 'runBackgroundRoutineSweep', runAs: 'taksal-scheduler' },
  { name: 'pr_autopilot_sweep', schedule: '*/15 * * * *', command: 'runPrAutopilotSweep', runAs: 'taksal-scheduler' },
  { name: 'connector_sync_sweep', schedule: '*/30 * * * *', command: 'runConnectorSyncSweep', runAs: 'taksal-scheduler' },
];

function msToIso(val: unknown): string {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return new Date(0).toISOString();
  return new Date(n).toISOString();
}

export function resolveMistriDbPath(explicitPath?: string): string {
  if (explicitPath?.trim()) return resolve(explicitPath.trim());
  const fromEnv = process.env.TAKSAL_DB_PATH?.trim() || process.env.MISTRI_DB_PATH?.trim();
  if (fromEnv) return resolve(fromEnv);
  return resolve(process.cwd(), 'taksal.db');
}

export async function inspectDurableWorkflowsSnapshot(options?: {
  readonly dbPath?: string;
  readonly limit?: number;
}): Promise<DurableWorkflowSnapshot> {
  const dbPath = resolveMistriDbPath(options?.dbPath);
  const limit = Math.max(1, Math.min(50, options?.limit ?? 20));
  const inspectedAt = new Date().toISOString();

  if (!existsSync(dbPath)) {
    return {
      dbPath,
      mistriVersion: '1.17.0',
      storeReady: false,
      inspectedAt,
      registeredWorkflows: TAKSAL_REGISTERED_WORKFLOWS,
      registeredJobs: TAKSAL_REGISTERED_JOBS,
      instances: [],
      recentJobs: [],
      counts: { running: 0, waitingApproval: 0, completed: 0, failed: 0, recentJobRuns: 0 },
    };
  }

  try {
    const where = { sqlite: dbPath } as const;
    const [wfPage, jobPage] = await Promise.all([
      inspectWorkflows(where, TAKSAL_JOB_POLICY, { limit }),
      inspectJobs(where, TAKSAL_JOB_POLICY, { limit }),
    ]);

    const instances: DurableWorkflowInstanceRow[] = wfPage.rows.map((r) => {
      const rec = r as unknown as Record<string, unknown>;
      const rawState = String(rec.state || 'running');
      const state: DurableWorkflowInstanceRow['state'] =
        rawState === 'waiting' ||
        rawState === 'completed' ||
        rawState === 'failed' ||
        rawState === 'diverged' ||
        rawState === 'cancelled'
          ? rawState
          : 'running';
      return {
        id: String(rec.id),
        workflow: String(rec.workflow),
        version: Number(rec.version) || 1,
        key: String(rec.key ?? ''),
        state,
        currentStep: rec.currentStep != null ? String(rec.currentStep) : null,
        waitEvent: rec.waitEvent != null ? String(rec.waitEvent) : null,
        wakeAt: rec.wakeAt != null ? msToIso(rec.wakeAt) : null,
        problem: rec.problem != null ? String(rec.problem) : null,
        createdAt: msToIso(rec.createdAt),
        updatedAt: msToIso(rec.updatedAt),
      };
    });

    const recentJobs: DurableJobRunRow[] = jobPage.rows.map((r) => {
      const rec = r as unknown as Record<string, unknown>;
      return {
        id: String(rec.id),
        job: String(rec.job),
        state: String(rec.state || 'scheduled'),
        attempts: Number(rec.attempts) || 0,
        maxAttempts: Number(rec.maxAttempts) || 3,
        lastCode: rec.lastCode != null ? String(rec.lastCode) : null,
        runAt: msToIso(rec.runAt),
        updatedAt: msToIso(rec.updatedAt),
      };
    });

    return {
      dbPath,
      mistriVersion: '1.17.0',
      storeReady: true,
      inspectedAt,
      registeredWorkflows: TAKSAL_REGISTERED_WORKFLOWS,
      registeredJobs: TAKSAL_REGISTERED_JOBS,
      instances,
      recentJobs,
      counts: {
        running: instances.filter((i) => i.state === 'running').length,
        waitingApproval: instances.filter((i) => i.state === 'waiting').length,
        completed: instances.filter((i) => i.state === 'completed').length,
        failed: instances.filter((i) => i.state === 'failed' || i.state === 'diverged').length,
        recentJobRuns: recentJobs.length,
      },
    };
  } catch {
    return {
      dbPath,
      mistriVersion: '1.17.0',
      storeReady: false,
      inspectedAt,
      registeredWorkflows: TAKSAL_REGISTERED_WORKFLOWS,
      registeredJobs: TAKSAL_REGISTERED_JOBS,
      instances: [],
      recentJobs: [],
      counts: { running: 0, waitingApproval: 0, completed: 0, failed: 0, recentJobRuns: 0 },
    };
  }
}

/**
 * Execute bounded Mistri 1.17.0 maintenance operations (`prune`, `cancel`, `retry`, `redrive_job`)
 * against the local SQLite durable workflow & job store.
 */
export async function runDurableWorkflowMaintenance(options: {
  readonly action: 'prune' | 'cancel' | 'retry' | 'redrive_job';
  readonly targetId?: string;
  readonly olderThanDays?: number;
  readonly operator?: string;
  readonly dbPath?: string;
}): Promise<DurableMaintenanceResult> {
  const dbPath = resolveMistriDbPath(options.dbPath);
  const operator = options.operator?.trim() || 'local-operator';
  if (!existsSync(dbPath)) {
    return {
      ok: false,
      action: options.action,
      summary: `Mistri SQLite store not found at ${dbPath}.`,
    };
  }
  const where = { sqlite: dbPath } as const;

  try {
    if (options.action === 'prune') {
      const days = Math.max(1, Math.min(365, options.olderThanDays ?? 7));
      const olderThanMs = days * 24 * 60 * 60 * 1000;
      const [jobsRes, wfRes] = await Promise.all([
        pruneJobs(where, TAKSAL_JOB_POLICY, { olderThanMs, batch: 200 }),
        pruneWorkflows(where, TAKSAL_JOB_POLICY, { olderThanMs, batch: 200 }),
      ]);
      return {
        ok: true,
        action: 'prune',
        prunedJobs: jobsRes.pruned,
        prunedWorkflows: wfRes.pruned,
        summary: `Mistri 1.17.0 maintenance pruned ${jobsRes.pruned} old job(s) and ${wfRes.pruned} completed workflow(s) older than ${days}d.`,
      };
    }

    if (options.action === 'cancel') {
      if (!options.targetId?.trim()) {
        return { ok: false, action: 'cancel', summary: 'Workflow instance ID is required to cancel.' };
      }
      const res = await cancelWorkflow(where, TAKSAL_JOB_POLICY, {
        id: options.targetId.trim(),
        operator,
      });
      return {
        ok: true,
        action: 'cancel',
        targetId: options.targetId.trim(),
        outcome: res.outcome,
        summary: `Workflow ${options.targetId.trim()}: ${res.outcome} (state: ${res.state}).`,
      };
    }

    if (options.action === 'retry') {
      if (!options.targetId?.trim()) {
        return { ok: false, action: 'retry', summary: 'Workflow instance ID is required to retry.' };
      }
      const res = await retryWorkflow(where, TAKSAL_JOB_POLICY, {
        id: options.targetId.trim(),
        operator,
        appId: 'taksal',
      });
      return {
        ok: true,
        action: 'retry',
        targetId: options.targetId.trim(),
        outcome: String((res as unknown as Record<string, unknown>).state ?? 'retried'),
        summary: `Re-queued workflow ${options.targetId.trim()} from its last good step.`,
      };
    }

    if (options.action === 'redrive_job') {
      if (!options.targetId?.trim()) {
        return { ok: false, action: 'redrive_job', summary: 'Job ID is required to redrive.' };
      }
      const res = await redriveJobs(where, TAKSAL_JOB_POLICY, {
        ids: [options.targetId.trim()],
        operator,
      });
      return {
        ok: true,
        action: 'redrive_job',
        targetId: options.targetId.trim(),
        outcome: `${res.length} redriven`,
        summary: `Redrove ${res.length} failed job(s) with a fresh retry budget.`,
      };
    }

    return { ok: false, action: options.action, summary: 'Unsupported maintenance action.' };
  } catch (err) {
    return {
      ok: false,
      action: options.action,
      targetId: options.targetId,
      summary: `Maintenance ${options.action} failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
