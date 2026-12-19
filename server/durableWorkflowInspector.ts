/**
 * Wave 95: Mistri 1.16.0 Durable Workflow & Scheduled Job Inspector
 * (`server/durableWorkflowInspector.ts`).
 *
 * Reads live durable workflow instances (`__mistri_workflow_instance`) and scheduled job
 * executions (`__mistri_job_job`) directly from the local Mistri SQLite database in
 * read-only mode, returning a structured snapshot for Cluster Studio / Routines.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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

export const TAKSAL_REGISTERED_WORKFLOWS: readonly RegisteredWorkflowSpec[] = [
  {
    name: 'pr_ci_healing_workflow',
    version: 1,
    triggerEvent: 'taksal.pr_ci_attention@1',
    approvalGate: 'approve_pr_ci_fix',
    runAs: 'taksal-scheduler',
    description: 'Suspends durably at w.waitForApproval() until an operator approves CI remediation, then dispatches triage.',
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

export function inspectDurableWorkflowsSnapshot(options?: {
  readonly dbPath?: string;
  readonly limit?: number;
}): DurableWorkflowSnapshot {
  const dbPath = resolveMistriDbPath(options?.dbPath);
  const limit = Math.max(1, Math.min(50, options?.limit ?? 20));
  const inspectedAt = new Date().toISOString();

  if (!existsSync(dbPath)) {
    return {
      dbPath,
      storeReady: false,
      inspectedAt,
      registeredWorkflows: TAKSAL_REGISTERED_WORKFLOWS,
      registeredJobs: TAKSAL_REGISTERED_JOBS,
      instances: [],
      recentJobs: [],
      counts: { running: 0, waitingApproval: 0, completed: 0, failed: 0, recentJobRuns: 0 },
    };
  }

  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const tables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name),
    );
    const hasWorkflowTable = tables.has('__mistri_workflow_instance');
    const hasJobTable = tables.has('__mistri_job_job');

    const instances: DurableWorkflowInstanceRow[] = [];
    if (hasWorkflowTable) {
      const rows = db
        .prepare(
          `SELECT id, workflow, version, key, state, current_step, wait_event, wake_at, problem, created_at, updated_at
           FROM "__mistri_workflow_instance"
           ORDER BY updated_at DESC
           LIMIT ?`,
        )
        .all(limit) as Record<string, unknown>[];
      for (const r of rows) {
        const rawState = String(r.state || 'running');
        const state: DurableWorkflowInstanceRow['state'] =
          rawState === 'waiting' ||
          rawState === 'completed' ||
          rawState === 'failed' ||
          rawState === 'diverged' ||
          rawState === 'cancelled'
            ? rawState
            : 'running';
        instances.push({
          id: String(r.id),
          workflow: String(r.workflow),
          version: Number(r.version) || 1,
          key: String(r.key),
          state,
          currentStep: r.current_step != null ? String(r.current_step) : null,
          waitEvent: r.wait_event != null ? String(r.wait_event) : null,
          wakeAt: r.wake_at != null ? msToIso(r.wake_at) : null,
          problem: r.problem != null ? String(r.problem) : null,
          createdAt: msToIso(r.created_at),
          updatedAt: msToIso(r.updated_at),
        });
      }
    }

    const recentJobs: DurableJobRunRow[] = [];
    if (hasJobTable) {
      const rows = db
        .prepare(
          `SELECT id, job, state, attempts, max_attempts, last_code, run_at, updated_at
           FROM "__mistri_job_job"
           ORDER BY updated_at DESC
           LIMIT ?`,
        )
        .all(limit) as Record<string, unknown>[];
      for (const r of rows) {
        recentJobs.push({
          id: String(r.id),
          job: String(r.job),
          state: String(r.state || 'scheduled'),
          attempts: Number(r.attempts) || 0,
          maxAttempts: Number(r.max_attempts) || 3,
          lastCode: r.last_code != null ? String(r.last_code) : null,
          runAt: msToIso(r.run_at),
          updatedAt: msToIso(r.updated_at),
        });
      }
    }

    return {
      dbPath,
      storeReady: hasWorkflowTable && hasJobTable,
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
      storeReady: false,
      inspectedAt,
      registeredWorkflows: TAKSAL_REGISTERED_WORKFLOWS,
      registeredJobs: TAKSAL_REGISTERED_JOBS,
      instances: [],
      recentJobs: [],
      counts: { running: 0, waitingApproval: 0, completed: 0, failed: 0, recentJobRuns: 0 },
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}
