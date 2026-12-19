/**
 * Wave 87: Autonomy Control Room policy, guardrails, cron next-run math, and job event ledger.
 *
 * Keeps scheduled background sweeps (`jobs.ts`) safe for unattended daily driving:
 * - Global Pause / Resume kill-switch
 * - Hard rolling-24h USD spend ceiling across all autonomous runs
 * - Concurrency cap & opt-in worktree execution / PR CI auto-remediation gates
 * - Durable ring buffer of recent job sweeps for the Routines & Workflows monitor
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export type AutonomyJobName = 'routine_sweep' | 'pr_autopilot_sweep' | 'connector_sync_sweep';

export interface AutonomyJobEvent {
  readonly id: string;
  readonly jobName: AutonomyJobName;
  readonly ranAt: string;
  readonly durationMs: number;
  readonly status: 'ok' | 'paused' | 'budget_blocked' | 'error';
  readonly triggered: number;
  readonly spendUsd: number;
  readonly summary: string;
  readonly error?: string | null;
}

export interface AutonomyPolicy {
  readonly paused: boolean;
  readonly dailySpendCapUsd: number;
  readonly autoExecuteRoutines: boolean;
  readonly autoFixFailingPrs: boolean;
  readonly enforceDistinctRequester: boolean;
  readonly maxConcurrentAutonomous: number;
  readonly updatedAt: string;
  readonly recentEvents: readonly AutonomyJobEvent[];
}

export interface ScheduledJobSpec {
  readonly jobName: AutonomyJobName;
  readonly label: string;
  readonly every: string;
  readonly description: string;
}

export const SCHEDULED_JOB_SPECS: readonly ScheduledJobSpec[] = [
  {
    jobName: 'routine_sweep',
    label: 'Routine Sweep',
    every: '*/5 * * * *',
    description: 'Executes due cron routines in isolated worktrees with token budgets.',
  },
  {
    jobName: 'pr_autopilot_sweep',
    label: 'PR Autopilot',
    every: '*/15 * * * *',
    description: 'Detects failing CI or review threads and queues Needs You fix approvals.',
  },
  {
    jobName: 'connector_sync_sweep',
    label: 'Connector Sync',
    every: '*/30 * * * *',
    description: 'Refreshes enabled Jira, Confluence, Slack, and Teams connectors.',
  },
] as const;

const MAX_RECENT_EVENTS = 30;

export function defaultAutonomyPolicy(nowIso = new Date().toISOString()): AutonomyPolicy {
  return {
    paused: false,
    dailySpendCapUsd: 10,
    autoExecuteRoutines: true,
    autoFixFailingPrs: true,
    enforceDistinctRequester: false,
    maxConcurrentAutonomous: 2,
    updatedAt: nowIso,
    recentEvents: [],
  };
}

export function resolveAutonomyPolicyPath(customPath?: string): string {
  if (customPath?.trim()) return resolve(customPath.trim());
  if (process.env.TAKSAL_AUTONOMY_POLICY_PATH?.trim()) {
    return resolve(process.env.TAKSAL_AUTONOMY_POLICY_PATH.trim());
  }
  const dbPath = process.env.TAKSAL_DB?.trim()
    ? resolve(process.cwd(), process.env.TAKSAL_DB.trim())
    : resolve(process.cwd(), 'taksal.db');
  return join(dirname(dbPath), '.taksal-autonomy-policy.json');
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeAutonomyPolicy(raw: unknown): AutonomyPolicy {
  const base = defaultAutonomyPolicy();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const eventsRaw = Array.isArray(obj.recentEvents) ? obj.recentEvents : [];
  const recentEvents: AutonomyJobEvent[] = [];
  for (const item of eventsRaw.slice(0, MAX_RECENT_EVENTS)) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const jobName =
      e.jobName === 'routine_sweep' ||
      e.jobName === 'pr_autopilot_sweep' ||
      e.jobName === 'connector_sync_sweep'
        ? e.jobName
        : null;
    if (!jobName) continue;
    const status =
      e.status === 'ok' || e.status === 'paused' || e.status === 'budget_blocked' || e.status === 'error'
        ? e.status
        : 'ok';
    recentEvents.push({
      id: typeof e.id === 'string' && e.id ? e.id : `${jobName}-${Date.now()}`,
      jobName,
      ranAt: typeof e.ranAt === 'string' && e.ranAt ? e.ranAt : base.updatedAt,
      durationMs: clampNumber(e.durationMs, 0, 0, 600_000),
      status,
      triggered: Math.round(clampNumber(e.triggered, 0, 0, 10_000)),
      spendUsd: Number(clampNumber(e.spendUsd, 0, 0, 10_000).toFixed(6)),
      summary: typeof e.summary === 'string' ? e.summary.slice(0, 400) : '',
      error: typeof e.error === 'string' && e.error ? e.error.slice(0, 300) : null,
    });
  }

  return {
    paused: Boolean(obj.paused),
    dailySpendCapUsd: Number(clampNumber(obj.dailySpendCapUsd, base.dailySpendCapUsd, 0.25, 500).toFixed(2)),
    autoExecuteRoutines: obj.autoExecuteRoutines !== false,
    autoFixFailingPrs: obj.autoFixFailingPrs !== false,
    enforceDistinctRequester: Boolean(obj.enforceDistinctRequester),
    maxConcurrentAutonomous: Math.round(clampNumber(obj.maxConcurrentAutonomous, base.maxConcurrentAutonomous, 1, 8)),
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : base.updatedAt,
    recentEvents,
  };
}

export function readAutonomyPolicy(policyPath?: string): AutonomyPolicy {
  const target = resolveAutonomyPolicyPath(policyPath);
  if (!existsSync(target)) return defaultAutonomyPolicy();
  try {
    const parsed = JSON.parse(readFileSync(target, 'utf8')) as unknown;
    return sanitizeAutonomyPolicy(parsed);
  } catch {
    return defaultAutonomyPolicy();
  }
}

export function writeAutonomyPolicy(policy: AutonomyPolicy, policyPath?: string): AutonomyPolicy {
  const target = resolveAutonomyPolicyPath(policyPath);
  const clean = sanitizeAutonomyPolicy(policy);
  mkdirSync(dirname(target), { recursive: true });
  const tmpPath = `${target}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(clean, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, target);
  return clean;
}

export function updateAutonomyPolicy(
  patch: Partial<Omit<AutonomyPolicy, 'recentEvents' | 'updatedAt'>>,
  policyPath?: string,
  nowIso = new Date().toISOString(),
): AutonomyPolicy {
  const current = readAutonomyPolicy(policyPath);
  const next: AutonomyPolicy = {
    ...current,
    ...(typeof patch.paused === 'boolean' ? { paused: patch.paused } : {}),
    ...(typeof patch.dailySpendCapUsd === 'number' ? { dailySpendCapUsd: patch.dailySpendCapUsd } : {}),
    ...(typeof patch.autoExecuteRoutines === 'boolean'
      ? { autoExecuteRoutines: patch.autoExecuteRoutines }
      : {}),
    ...(typeof patch.autoFixFailingPrs === 'boolean' ? { autoFixFailingPrs: patch.autoFixFailingPrs } : {}),
    ...(typeof patch.maxConcurrentAutonomous === 'number'
      ? { maxConcurrentAutonomous: patch.maxConcurrentAutonomous }
      : {}),
    updatedAt: nowIso,
  };
  return writeAutonomyPolicy(next, policyPath);
}

export function recordAutonomyJobEvent(
  event: Omit<AutonomyJobEvent, 'id'> & { readonly id?: string },
  policyPath?: string,
): AutonomyPolicy {
  const current = readAutonomyPolicy(policyPath);
  const entry: AutonomyJobEvent = {
    id: event.id ?? `${event.jobName}-${Date.parse(event.ranAt) || Date.now()}`,
    jobName: event.jobName,
    ranAt: event.ranAt,
    durationMs: Math.max(0, Math.round(event.durationMs)),
    status: event.status,
    triggered: Math.max(0, Math.round(event.triggered)),
    spendUsd: Number(Math.max(0, event.spendUsd).toFixed(6)),
    summary: event.summary.slice(0, 400),
    error: event.error ? event.error.slice(0, 300) : null,
  };
  const next: AutonomyPolicy = {
    ...current,
    updatedAt: event.ranAt,
    recentEvents: [entry, ...current.recentEvents].slice(0, MAX_RECENT_EVENTS),
  };
  return writeAutonomyPolicy(next, policyPath);
}

export interface GuardrailDecision {
  readonly allowed: boolean;
  readonly reason: 'ok' | 'paused' | 'daily_cap_reached' | 'concurrency_cap';
  readonly remainingUsd: number;
  readonly message: string;
}

export function evaluateAutonomyGuardrails(params: {
  readonly policy: AutonomyPolicy;
  readonly todaySpendUsd: number;
  readonly activeAutonomousCount?: number;
}): GuardrailDecision {
  const spent = Math.max(0, Number(params.todaySpendUsd) || 0);
  const cap = Math.max(0.25, Number(params.policy.dailySpendCapUsd) || 10);
  const remainingUsd = Number(Math.max(0, cap - spent).toFixed(4));
  const activeCount = Math.max(0, Math.round(params.activeAutonomousCount ?? 0));

  if (params.policy.paused) {
    return {
      allowed: false,
      reason: 'paused',
      remainingUsd,
      message: 'Autonomy kill-switch is paused; scheduled sweep skipped.',
    };
  }
  if (spent >= cap) {
    return {
      allowed: false,
      reason: 'daily_cap_reached',
      remainingUsd: 0,
      message: `Rolling 24h spend ($${spent.toFixed(2)}) reached daily cap ($${cap.toFixed(2)}); sweep paused.`,
    };
  }
  if (activeCount >= params.policy.maxConcurrentAutonomous) {
    return {
      allowed: false,
      reason: 'concurrency_cap',
      remainingUsd,
      message: `${activeCount}/${params.policy.maxConcurrentAutonomous} autonomous runs already in flight.`,
    };
  }
  return {
    allowed: true,
    reason: 'ok',
    remainingUsd,
    message: `Guardrails healthy ($${remainingUsd.toFixed(2)} remaining of $${cap.toFixed(2)} daily cap).`,
  };
}

function matchCronFieldSimple(field: string, value: number, min: number, max: number): boolean {
  const trimmed = field.trim();
  if (!trimmed || trimmed === '*') return true;
  for (const part of trimmed.split(',')) {
    const seg = part.trim();
    if (!seg) continue;
    const [rangePart, stepPart] = seg.split('/');
    const step = stepPart ? Math.max(1, Number.parseInt(stepPart, 10)) : 1;
    if (!Number.isFinite(step) || step <= 0) continue;
    if (rangePart === '*' || rangePart === '') {
      if ((value - min) % step === 0) return true;
      continue;
    }
    if (rangePart.includes('-')) {
      const [loStr, hiStr] = rangePart.split('-');
      const lo = Number.parseInt(loStr, 10);
      const hi = Number.parseInt(hiStr, 10);
      if (Number.isFinite(lo) && Number.isFinite(hi) && value >= lo && value <= hi && (value - lo) % step === 0) {
        return true;
      }
      continue;
    }
    const exact = Number.parseInt(rangePart, 10);
    if (Number.isFinite(exact) && exact >= min && exact <= max && value === exact) {
      return true;
    }
  }
  return false;
}

/**
 * Compute the next UTC minute strictly after `fromDate` that matches a 5-field cron expression.
 * Scans up to 7 days (10,080 minutes) deterministically with zero external dependencies.
 */
export function computeNextCronRunIso(cronExpr: string, fromDate: Date = new Date()): string | null {
  const aliases: Record<string, string> = {
    '@hourly': '0 * * * *',
    '@daily': '0 0 * * *',
    '@weekly': '0 0 * * 0',
    '@monthly': '0 0 1 * *',
  };
  const trimmed = String(cronExpr || '').trim();
  if (!trimmed) return null;
  const expanded = aliases[trimmed.toLowerCase()] ?? trimmed;
  const parts = expanded.split(/\s+/);
  if (parts.length !== 5) return null;
  const [minF, hourF, domF, monF, dowF] = parts;

  const startMs = (Math.floor(fromDate.getTime() / 60_000) + 1) * 60_000;
  const maxMinutes = 7 * 24 * 60;
  for (let i = 0; i < maxMinutes; i += 1) {
    const candidate = new Date(startMs + i * 60_000);
    if (
      matchCronFieldSimple(minF, candidate.getUTCMinutes(), 0, 59) &&
      matchCronFieldSimple(hourF, candidate.getUTCHours(), 0, 23) &&
      matchCronFieldSimple(domF, candidate.getUTCDate(), 1, 31) &&
      matchCronFieldSimple(monF, candidate.getUTCMonth() + 1, 1, 12) &&
      matchCronFieldSimple(dowF, candidate.getUTCDay(), 0, 6)
    ) {
      return candidate.toISOString();
    }
  }
  return null;
}

export interface AutonomyControlSnapshot {
  readonly policy: Omit<AutonomyPolicy, 'recentEvents'>;
  readonly todaySpendUsd: number;
  readonly remainingUsd: number;
  readonly activeAutonomousCount: number;
  readonly guardrail: GuardrailDecision;
  readonly jobs: readonly {
    readonly jobName: AutonomyJobName;
    readonly label: string;
    readonly every: string;
    readonly description: string;
    readonly nextRunAt: string | null;
    readonly lastEvent: AutonomyJobEvent | null;
  }[];
  readonly recentEvents: readonly AutonomyJobEvent[];
}

export function buildAutonomyControlSnapshot(params: {
  readonly policy: AutonomyPolicy;
  readonly todaySpendUsd: number;
  readonly activeAutonomousCount: number;
  readonly now?: Date;
}): AutonomyControlSnapshot {
  const now = params.now ?? new Date();
  const guardrail = evaluateAutonomyGuardrails({
    policy: params.policy,
    todaySpendUsd: params.todaySpendUsd,
    activeAutonomousCount: params.activeAutonomousCount,
  });

  const jobs = SCHEDULED_JOB_SPECS.map((spec) => ({
    ...spec,
    nextRunAt: params.policy.paused ? null : computeNextCronRunIso(spec.every, now),
    lastEvent: params.policy.recentEvents.find((e) => e.jobName === spec.jobName) ?? null,
  }));

  return {
    policy: {
      paused: params.policy.paused,
      dailySpendCapUsd: params.policy.dailySpendCapUsd,
      autoExecuteRoutines: params.policy.autoExecuteRoutines,
      autoFixFailingPrs: params.policy.autoFixFailingPrs,
      enforceDistinctRequester: params.policy.enforceDistinctRequester,
      maxConcurrentAutonomous: params.policy.maxConcurrentAutonomous,
      updatedAt: params.policy.updatedAt,
    },
    todaySpendUsd: Number(Math.max(0, params.todaySpendUsd).toFixed(4)),
    remainingUsd: guardrail.remainingUsd,
    activeAutonomousCount: params.activeAutonomousCount,
    guardrail,
    jobs,
    recentEvents: params.policy.recentEvents,
  };
}
