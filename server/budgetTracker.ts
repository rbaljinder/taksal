/**
 * Daily & Per-Repo Spend Cap Policy Evaluator (`server/budgetTracker.ts`).
 *
 * Evaluates session spend telemetry against operator-configured soft warning and
 * optional hard-pause caps (per day and per repository) before launching expensive
 * multi-agent Race or DAG runs.
 */

export interface SpendCapPolicy {
  readonly dailyWarnUsd: number;
  readonly dailyHardCapUsd: number;
  readonly repoWarnUsd: number;
  readonly hardPauseEnabled: boolean;
}

export const DEFAULT_SPEND_CAP_POLICY: SpendCapPolicy = {
  dailyWarnUsd: 5,
  dailyHardCapUsd: 20,
  repoWarnUsd: 3,
  hardPauseEnabled: false,
};

export interface SessionSpendSample {
  readonly repositoryId?: number | null;
  readonly estimatedCostUsd?: number | null;
  readonly updatedAt?: string | null;
  readonly createdAt?: string | null;
}

export interface SpendBudgetEvaluation {
  readonly todaySpendUsd: number;
  readonly repoSpendUsd: number;
  readonly dailyWarnPct: number;
  readonly dailyHardPct: number;
  readonly repoWarnPct: number;
  readonly status: 'ok' | 'warn' | 'exceeded';
  readonly shouldBlockLaunch: boolean;
  readonly headline: string;
}

export function normalizeSpendCapPolicy(raw?: Partial<SpendCapPolicy> | null): SpendCapPolicy {
  const num = (v: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
  };
  const dailyWarnUsd = num(raw?.dailyWarnUsd, DEFAULT_SPEND_CAP_POLICY.dailyWarnUsd, 0.25, 1000);
  const dailyHardCapUsd = Math.max(
    dailyWarnUsd,
    num(raw?.dailyHardCapUsd, DEFAULT_SPEND_CAP_POLICY.dailyHardCapUsd, 0.5, 5000),
  );
  const repoWarnUsd = num(raw?.repoWarnUsd, DEFAULT_SPEND_CAP_POLICY.repoWarnUsd, 0.25, 1000);
  return {
    dailyWarnUsd,
    dailyHardCapUsd,
    repoWarnUsd,
    hardPauseEnabled: Boolean(raw?.hardPauseEnabled),
  };
}

export function evaluateSpendBudget(opts: {
  readonly policy: SpendCapPolicy;
  readonly sessions: readonly SessionSpendSample[];
  readonly activeRepoId?: number | null;
  readonly nowIso?: string;
}): SpendBudgetEvaluation {
  const policy = normalizeSpendCapPolicy(opts.policy);
  const todayPrefix = (opts.nowIso ?? new Date().toISOString()).slice(0, 10);

  let todaySpendUsd = 0;
  let repoSpendUsd = 0;
  for (const s of opts.sessions) {
    const cost = Number(s.estimatedCostUsd ?? 0);
    if (!Number.isFinite(cost) || cost <= 0) continue;
    const stamp = String(s.updatedAt ?? s.createdAt ?? '');
    if (!stamp || stamp.startsWith(todayPrefix)) {
      todaySpendUsd += cost;
    }
    if (opts.activeRepoId != null && s.repositoryId === opts.activeRepoId) {
      repoSpendUsd += cost;
    }
  }

  todaySpendUsd = Math.round(todaySpendUsd * 10_000) / 10_000;
  repoSpendUsd = Math.round(repoSpendUsd * 10_000) / 10_000;

  const dailyWarnPct = Math.min(999, Math.round((todaySpendUsd / Math.max(0.01, policy.dailyWarnUsd)) * 100));
  const dailyHardPct = Math.min(999, Math.round((todaySpendUsd / Math.max(0.01, policy.dailyHardCapUsd)) * 100));
  const repoWarnPct = Math.min(999, Math.round((repoSpendUsd / Math.max(0.01, policy.repoWarnUsd)) * 100));

  const exceededHard = todaySpendUsd >= policy.dailyHardCapUsd;
  const warnDaily = todaySpendUsd >= policy.dailyWarnUsd;
  const warnRepo = repoSpendUsd >= policy.repoWarnUsd;

  const status: SpendBudgetEvaluation['status'] = exceededHard
    ? 'exceeded'
    : warnDaily || warnRepo
      ? 'warn'
      : 'ok';

  const shouldBlockLaunch = exceededHard && policy.hardPauseEnabled;
  const headline = exceededHard
    ? `Daily spend cap reached ($${todaySpendUsd.toFixed(2)} / $${policy.dailyHardCapUsd.toFixed(2)})${policy.hardPauseEnabled ? ' — Race/DAG launches paused' : ''}`
    : warnDaily
      ? `Daily spend warning: $${todaySpendUsd.toFixed(2)} today (warn at $${policy.dailyWarnUsd.toFixed(2)})`
      : warnRepo
        ? `Repo spend warning: $${repoSpendUsd.toFixed(2)} on active repo (warn at $${policy.repoWarnUsd.toFixed(2)})`
        : `Spend healthy: $${todaySpendUsd.toFixed(2)} today / $${policy.dailyHardCapUsd.toFixed(2)} cap`;

  return {
    todaySpendUsd,
    repoSpendUsd,
    dailyWarnPct,
    dailyHardPct,
    repoWarnPct,
    status,
    shouldBlockLaunch,
    headline,
  };
}
