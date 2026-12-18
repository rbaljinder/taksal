/**
 * Pure scheduling and sweep planners backing Mistri 1.15.11 `jobs.ts`.
 * Kept side-effect free so cron matching, cooldowns, and budgets are 100% unit-tested.
 */

export interface ScheduledRoutineRow {
  id: number;
  repository_id: number;
  name: string;
  kind: string;
  trigger_kind: string;
  cron_expr?: string | null;
  enabled: number | boolean;
  last_status?: string | null;
  last_run_at?: string | null;
  token_budget?: number | null;
}

export interface SweepPullRequestRow {
  id: number;
  repository_id?: number | null;
  repo_slug: string;
  pr_number: number;
  title: string;
  state: string;
  ci_status?: string | null;
  review_decision?: string | null;
  unresolved_comments?: number | null;
  updated_at?: string | null;
}

export interface SweepConnectorRow {
  id: number;
  provider: string;
  name: string;
  enabled: number | boolean;
  status?: string | null;
  last_sync_at?: string | null;
}

function matchCronField(field: string, value: number, min: number, max: number): boolean {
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

function normalizeCronExpr(raw: string): string | null {
  const expr = String(raw || '').trim();
  if (!expr) return null;
  const aliases: Record<string, string> = {
    '@hourly': '0 * * * *',
    '@daily': '0 0 * * *',
    '@weekly': '0 0 * * 0',
    '@monthly': '0 0 1 * *',
  };
  const expanded = aliases[expr.toLowerCase()] ?? expr;
  const parts = expanded.split(/\s+/);
  return parts.length === 5 ? expanded : null;
}

/**
 * Evaluates whether a 5-field UTC cron expression had a due slot in the lookback window
 * `(now - windowMs, now]` that has not already been executed since `lastRunAtIso`.
 */
export function isCronDue(
  cronExpr: string | null | undefined,
  lastRunAtIso: string | null | undefined,
  now: Date = new Date(),
  lookbackMinutes = 5,
): boolean {
  const normalized = normalizeCronExpr(cronExpr ?? '');
  if (!normalized) return false;
  const [minF, hourF, domF, monF, dowF] = normalized.split(/\s+/);

  const lastRunMs = lastRunAtIso ? Date.parse(lastRunAtIso) : NaN;
  const nowFloorMs = Math.floor(now.getTime() / 60_000) * 60_000;
  const steps = Math.max(1, Math.min(60, Math.floor(lookbackMinutes)));

  for (let offset = 0; offset < steps; offset += 1) {
    const slotMs = nowFloorMs - offset * 60_000;
    if (Number.isFinite(lastRunMs) && lastRunMs >= slotMs) {
      return false;
    }
    const d = new Date(slotMs);
    const ok =
      matchCronField(minF, d.getUTCMinutes(), 0, 59) &&
      matchCronField(hourF, d.getUTCHours(), 0, 23) &&
      matchCronField(domF, d.getUTCDate(), 1, 31) &&
      matchCronField(monF, d.getUTCMonth() + 1, 1, 12) &&
      matchCronField(dowF, d.getUTCDay(), 0, 6);
    if (ok) return true;
  }
  return false;
}

export function planRoutineSweep<T extends ScheduledRoutineRow>(params: {
  routines: readonly T[];
  now?: Date;
  lookbackMinutes?: number;
  maxPerTick?: number;
}): { due: T[]; skipped: Array<{ id: number; reason: string }> } {
  const now = params.now ?? new Date();
  const lookbackMinutes = params.lookbackMinutes ?? 5;
  const maxPerTick = Math.max(1, params.maxPerTick ?? 4);
  const due: T[] = [];
  const skipped: Array<{ id: number; reason: string }> = [];

  for (const rt of params.routines) {
    if (!rt.enabled) {
      skipped.push({ id: rt.id, reason: 'disabled' });
      continue;
    }
    if (rt.trigger_kind !== 'schedule') {
      skipped.push({ id: rt.id, reason: `trigger:${rt.trigger_kind}` });
      continue;
    }
    if (rt.last_status === 'running') {
      skipped.push({ id: rt.id, reason: 'already_running' });
      continue;
    }
    if (!isCronDue(rt.cron_expr, rt.last_run_at, now, lookbackMinutes)) {
      skipped.push({ id: rt.id, reason: 'not_due' });
      continue;
    }
    if (due.length >= maxPerTick) {
      skipped.push({ id: rt.id, reason: 'tick_cap' });
      continue;
    }
    due.push(rt);
  }
  return { due, skipped };
}

export interface AutopilotCandidate {
  prId: number;
  repoSlug: string;
  prNumber: number;
  title: string;
  reasons: Array<'ci_failing' | 'unresolved_comments' | 'changes_requested'>;
}

export function planPrAutopilotSweep(params: {
  prs: readonly SweepPullRequestRow[];
  maxPerTick?: number;
}): { candidates: AutopilotCandidate[]; healthyCount: number } {
  const maxPerTick = Math.max(1, params.maxPerTick ?? 10);
  const candidates: AutopilotCandidate[] = [];
  let healthyCount = 0;

  for (const pr of params.prs) {
    if (pr.state !== 'open') continue;
    const reasons: AutopilotCandidate['reasons'] = [];
    const ci = String(pr.ci_status || '').toLowerCase();
    if (['failing', 'failure', 'error', 'timed_out'].includes(ci)) {
      reasons.push('ci_failing');
    }
    if ((pr.unresolved_comments ?? 0) > 0) {
      reasons.push('unresolved_comments');
    }
    if (String(pr.review_decision || '').toLowerCase() === 'changes_requested') {
      reasons.push('changes_requested');
    }
    if (reasons.length === 0) {
      healthyCount += 1;
      continue;
    }
    if (candidates.length < maxPerTick) {
      candidates.push({
        prId: pr.id,
        repoSlug: pr.repo_slug,
        prNumber: pr.pr_number,
        title: pr.title,
        reasons,
      });
    }
  }
  return { candidates, healthyCount };
}

export function planConnectorSyncSweep<T extends SweepConnectorRow>(params: {
  connectors: readonly T[];
  now?: Date;
  minIntervalMs?: number;
}): { due: T[]; skipped: number } {
  const nowMs = (params.now ?? new Date()).getTime();
  const minIntervalMs = Math.max(60_000, params.minIntervalMs ?? 25 * 60_000);
  const due: T[] = [];
  let skipped = 0;

  for (const conn of params.connectors) {
    if (!conn.enabled) {
      skipped += 1;
      continue;
    }
    const lastMs = conn.last_sync_at ? Date.parse(conn.last_sync_at) : NaN;
    if (Number.isFinite(lastMs) && nowMs - lastMs < minIntervalMs) {
      skipped += 1;
      continue;
    }
    due.push(conn);
  }
  return { due, skipped };
}
