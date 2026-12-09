/**
 * Taksal Background Routine & GitHub Sync Scheduler (`server/scheduler.ts`).
 *
 * Opt-in lightweight local scheduler (`TAKSAL_SCHEDULER=1`, `npx taksal --scheduler`, or
 * `taksal scheduler [--once] [--dry-run] [--sync-github]`) that evaluates:
 * - Cron-scheduled routines (`trigger_kind = 'schedule'`)
 * - CI failure routines (`trigger_kind = 'on_ci_fail'` when open watched PRs report `ci_status = 'failing'`)
 * - PR comment routines (`trigger_kind = 'on_pr_comment'` when open watched PRs have `unresolved_comments > 0`)
 * - Periodic GitHub PR & CI cockpit sync (`syncGithubCockpit`)
 *
 * Safety guardrails:
 * - Strictly loopback-only HTTP command dispatch (127.0.0.1 / localhost / ::1).
 * - Hard 24-hour rolling token cap (`TAKSAL_SCHEDULER_DAILY_TOKEN_CAP`, default 500,000 tokens)
 *   plus per-routine `token_budget` enforcement inside `runRoutineNow`.
 * - Cooldown gating prevents duplicate triggers within the same minute or event storm loops.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { recordBackgroundAlert } from './notifications.ts';

export interface SchedulableRoutineRow {
  readonly id: number;
  readonly repository_id: number;
  readonly name: string;
  readonly kind: string;
  readonly trigger_kind: string;
  readonly cron_expr: string | null;
  readonly token_budget: number | null;
  readonly enabled: number | boolean | null;
  readonly last_run_at: string | null;
}

export interface SchedulableGithubPrRow {
  readonly id: number;
  readonly repository_id: number;
  readonly repo_slug: string;
  readonly pr_number: number;
  readonly state: string;
  readonly ci_status: string;
  readonly unresolved_comments: number;
  readonly updated_at: string;
}

export interface DueRoutineDecision {
  readonly routineId: number;
  readonly routineName: string;
  readonly triggerSource: 'schedule' | 'event';
  readonly reason: string;
  readonly tokenBudget: number;
  readonly skipped: boolean;
  readonly skipReason?: string;
}

export interface SchedulerTickOptions {
  readonly dbPath: string;
  readonly baseUrl: string;
  readonly now?: Date;
  readonly dryRun?: boolean;
  readonly syncGithub?: boolean;
  readonly dailyTokenCap?: number;
  readonly minEventCooldownMs?: number;
}

export interface SchedulerTickReport {
  readonly ranAt: string;
  readonly dryRun: boolean;
  readonly spentTokens24h: number;
  readonly dailyTokenCap: number;
  readonly githubSynced: boolean;
  readonly triggered: readonly {
    readonly routineId: number;
    readonly routineName: string;
    readonly triggerSource: 'schedule' | 'event';
    readonly reason: string;
    readonly status: string;
    readonly message: string;
  }[];
  readonly skipped: readonly DueRoutineDecision[];
  readonly errors: readonly string[];
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const CRON_PRESETS: Readonly<Record<string, string>> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@every_5m': '*/5 * * * *',
  '@every_15m': '*/15 * * * *',
  '@every_30m': '*/30 * * * *',
};

function matchesCronField(fieldExpr: string, value: number, min: number, max: number): boolean {
  const parts = fieldExpr.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return false;

  for (const part of parts) {
    if (part === '*') return true;

    const [rangeRaw, stepRaw] = part.split('/');
    const step = stepRaw ? Number.parseInt(stepRaw, 10) : 1;
    if (!Number.isInteger(step) || step <= 0) continue;

    if (rangeRaw === '*') {
      if ((value - min) % step === 0) return true;
      continue;
    }

    if (rangeRaw && rangeRaw.includes('-')) {
      const [startStr, endStr] = rangeRaw.split('-');
      const start = Number.parseInt(startStr ?? '', 10);
      const end = Number.parseInt(endStr ?? '', 10);
      if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
      const clampedStart = Math.max(min, start);
      const clampedEnd = Math.min(max, end);
      if (value >= clampedStart && value <= clampedEnd && (value - clampedStart) % step === 0) {
        return true;
      }
      continue;
    }

    const exact = Number.parseInt(rangeRaw ?? '', 10);
    if (Number.isInteger(exact) && exact >= min && exact <= max && value === exact) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluate a standard 5-field cron expression (`min hour dom month dow`) or preset
 * (`@hourly`, `@daily`, `@weekly`, `@every_5m`, `@every_15m`, `@every_30m`) against `date` (local time).
 */
export function matchesCronExpression(expr: string | null | undefined, date: Date): boolean {
  if (!expr) return false;
  const trimmed = expr.trim().toLowerCase();
  if (!trimmed) return false;
  const normalized = CRON_PRESETS[trimmed] ?? trimmed;
  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) return false;

  const [minF, hourF, domF, monthF, dowF] = fields as [string, string, string, string, string];
  const minute = date.getMinutes();
  const hour = date.getHours();
  const dom = date.getDate();
  const month = date.getMonth() + 1;
  const dow = date.getDay(); // 0 = Sunday .. 6 = Saturday

  const dowMatches =
    matchesCronField(dowF, dow, 0, 7) || (dow === 0 && matchesCronField(dowF, 7, 0, 7));

  return (
    matchesCronField(minF, minute, 0, 59) &&
    matchesCronField(hourF, hour, 0, 23) &&
    matchesCronField(domF, dom, 1, 31) &&
    matchesCronField(monthF, month, 1, 12) &&
    dowMatches
  );
}

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Pure decision engine determining which enabled routines are due at `now`
 * while enforcing per-routine cooldowns and the rolling 24h token budget cap.
 */
export function evaluateDueRoutines(input: {
  readonly routines: readonly SchedulableRoutineRow[];
  readonly githubPrs: readonly SchedulableGithubPrRow[];
  readonly now: Date;
  readonly spentTokens24h: number;
  readonly dailyTokenCap?: number;
  readonly minEventCooldownMs?: number;
}): DueRoutineDecision[] {
  const dailyCap = input.dailyTokenCap ?? 500_000;
  const minCooldownMs = input.minEventCooldownMs ?? 5 * 60_000;
  const nowMs = input.now.getTime();
  const decisions: DueRoutineDecision[] = [];
  let projectedSpend = Math.max(0, input.spentTokens24h);

  const openPrsByRepo = new Map<number, SchedulableGithubPrRow[]>();
  for (const pr of input.githubPrs) {
    if (pr.state !== 'open' && pr.state !== 'draft') continue;
    const list = openPrsByRepo.get(pr.repository_id) ?? [];
    list.push(pr);
    openPrsByRepo.set(pr.repository_id, list);
  }

  for (const rt of input.routines) {
    if (!rt.enabled) continue;
    const lastMs = parseIsoMs(rt.last_run_at);
    const budget = Math.max(0, Number(rt.token_budget ?? 80_000));

    let triggerSource: 'schedule' | 'event' | null = null;
    let reason = '';

    if (rt.trigger_kind === 'schedule') {
      if (matchesCronExpression(rt.cron_expr, input.now)) {
        // Avoid re-running within the same 55-second minute window.
        if (nowMs - lastMs >= 55_000) {
          triggerSource = 'schedule';
          reason = `Cron "${rt.cron_expr}" matched at ${input.now.toISOString()}`;
        }
      }
    } else if (rt.trigger_kind === 'on_ci_fail') {
      const failing = (openPrsByRepo.get(rt.repository_id) ?? []).filter(
        (pr) => pr.ci_status === 'failing' && parseIsoMs(pr.updated_at) > lastMs,
      );
      if (failing.length > 0 && nowMs - lastMs >= minCooldownMs) {
        triggerSource = 'event';
        reason = `CI failing on ${failing.map((p) => `${p.repo_slug}#${p.pr_number}`).join(', ')}`;
      }
    } else if (rt.trigger_kind === 'on_pr_comment') {
      const commented = (openPrsByRepo.get(rt.repository_id) ?? []).filter(
        (pr) => pr.unresolved_comments > 0 && parseIsoMs(pr.updated_at) > lastMs,
      );
      if (commented.length > 0 && nowMs - lastMs >= minCooldownMs) {
        triggerSource = 'event';
        reason = `Unresolved PR comments on ${commented.map((p) => `${p.repo_slug}#${p.pr_number}`).join(', ')}`;
      }
    }

    if (!triggerSource) continue;

    if (budget <= 0) {
      decisions.push({
        routineId: rt.id,
        routineName: rt.name,
        triggerSource,
        reason,
        tokenBudget: budget,
        skipped: true,
        skipReason: 'Routine token_budget is 0.',
      });
      continue;
    }

    if (projectedSpend + budget > dailyCap) {
      decisions.push({
        routineId: rt.id,
        routineName: rt.name,
        triggerSource,
        reason,
        tokenBudget: budget,
        skipped: true,
        skipReason: `Daily scheduler cap reached (${projectedSpend.toLocaleString()} + ${budget.toLocaleString()} > ${dailyCap.toLocaleString()} tok).`,
      });
      continue;
    }

    projectedSpend += budget;
    decisions.push({
      routineId: rt.id,
      routineName: rt.name,
      triggerSource,
      reason,
      tokenBudget: budget,
      skipped: false,
    });
  }

  return decisions;
}

function validateLoopbackBaseUrl(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  const parsed = new URL(clean);
  if (!['http:', 'https:'].includes(parsed.protocol) || !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Taksal Scheduler only targets loopback servers, refused "${parsed.origin}".`);
  }
  return clean;
}

async function dispatchLocalCommand(
  baseUrl: string,
  command: string,
  key: Record<string, unknown>,
  input: Record<string, unknown>,
): Promise<{ readonly result?: Record<string, unknown> }> {
  const cleanBase = validateLoopbackBaseUrl(baseUrl);
  const origin = new URL(cleanBase).origin;
  const headers = { 'content-type': 'application/json', origin };

  const prepRes = await fetch(`${cleanBase}/api/commands/prepare?app=taksal`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ command, commandVersion: 1, key }),
  });
  const prepBody = (await prepRes.json().catch(() => ({}))) as {
    expectedVersion?: string;
    message?: string;
    error?: string;
  };
  if (!prepRes.ok) {
    throw new Error(`prepare(${command}) HTTP ${prepRes.status}: ${prepBody.message || prepBody.error || 'failed'}`);
  }

  const execRes = await fetch(`${cleanBase}/api/commands/execute?app=taksal`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      command,
      commandVersion: 1,
      key,
      expectedVersion: prepBody.expectedVersion,
      idempotencyKey: randomBytes(16).toString('base64url'),
      input,
    }),
  });
  const execBody = (await execRes.json().catch(() => ({}))) as {
    result?: Record<string, unknown>;
    message?: string;
    error?: string;
    errors?: Array<{ message?: string }>;
  };
  if (!execRes.ok || (Array.isArray(execBody.errors) && execBody.errors.length > 0)) {
    throw new Error(
      `execute(${command}) HTTP ${execRes.status}: ${execBody.message || execBody.error || execBody.errors?.[0]?.message || 'refused'}`,
    );
  }
  return execBody;
}

/**
 * Execute a single scheduler evaluation & dispatch tick against SQLite + local Taksal HTTP API.
 */
export async function runSchedulerTick(opts: SchedulerTickOptions): Promise<SchedulerTickReport> {
  const now = opts.now ?? new Date();
  const dryRun = Boolean(opts.dryRun);
  const dailyTokenCap =
    opts.dailyTokenCap ??
    (Number(process.env.TAKSAL_SCHEDULER_DAILY_TOKEN_CAP) > 0
      ? Number(process.env.TAKSAL_SCHEDULER_DAILY_TOKEN_CAP)
      : 500_000);

  if (!existsSync(opts.dbPath)) {
    return {
      ranAt: now.toISOString(),
      dryRun,
      spentTokens24h: 0,
      dailyTokenCap,
      githubSynced: false,
      triggered: [],
      skipped: [],
      errors: [`Database not found at ${opts.dbPath}`],
    };
  }

  const db = new DatabaseSync(opts.dbPath, { readOnly: true });
  let routines: SchedulableRoutineRow[] = [];
  let githubPrs: SchedulableGithubPrRow[] = [];
  let spentTokens24h = 0;
  let watchedRepoId: number | null = null;

  try {
    routines = db
      .prepare(
        `SELECT id, repository_id, name, kind, trigger_kind, cron_expr, token_budget, enabled, last_run_at
         FROM routine WHERE enabled = 1 ORDER BY id ASC`,
      )
      .all() as unknown as SchedulableRoutineRow[];

    githubPrs = db
      .prepare(
        `SELECT id, repository_id, repo_slug, pr_number, state, ci_status, unresolved_comments, updated_at
         FROM github_pr WHERE state IN ('open', 'draft') ORDER BY updated_at DESC`,
      )
      .all() as unknown as SchedulableGithubPrRow[];

    const cutoffIso = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
    const spendRow = db
      .prepare(
        `SELECT COALESCE(SUM(tokens_used), 0) AS total
         FROM routine_run
         WHERE trigger_source IN ('schedule', 'event') AND created_at >= ?`,
      )
      .get(cutoffIso) as { total?: number } | undefined;
    spentTokens24h = Number(spendRow?.total ?? 0);

    const watchedRepo = db
      .prepare('SELECT id FROM repository WHERE watched = 1 AND active = 1 ORDER BY id ASC LIMIT 1')
      .get() as { id?: number } | undefined;
    watchedRepoId = watchedRepo?.id != null ? Number(watchedRepo.id) : null;
  } finally {
    db.close();
  }

  const errors: string[] = [];
  let githubSynced = false;

  if (opts.syncGithub && watchedRepoId != null && !dryRun) {
    try {
      await dispatchLocalCommand(opts.baseUrl, 'syncGithubCockpit', { id: watchedRepoId }, {});
      githubSynced = true;
    } catch (err) {
      errors.push(`syncGithubCockpit: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const decisions = evaluateDueRoutines({
    routines,
    githubPrs,
    now,
    spentTokens24h,
    dailyTokenCap,
    minEventCooldownMs: opts.minEventCooldownMs,
  });

  const skipped = decisions.filter((d) => d.skipped);
  const due = decisions.filter((d) => !d.skipped);
  const triggered: Array<{
    readonly routineId: number;
    readonly routineName: string;
    readonly triggerSource: 'schedule' | 'event';
    readonly reason: string;
    readonly status: string;
    readonly message: string;
  }> = [];

  for (const item of due) {
    if (dryRun) {
      triggered.push({
        routineId: item.routineId,
        routineName: item.routineName,
        triggerSource: item.triggerSource,
        reason: item.reason,
        status: 'dry_run',
        message: `Would trigger routine #${item.routineId} (${item.routineName})`,
      });
      continue;
    }

    try {
      const res = await dispatchLocalCommand(
        opts.baseUrl,
        'runRoutineNow',
        { id: item.routineId },
        { trigger_source: item.triggerSource },
      );
      const status = String(res.result?.status ?? 'applied');
      const message = String(res.result?.message ?? `Ran routine #${item.routineId}`);
      triggered.push({
        routineId: item.routineId,
        routineName: item.routineName,
        triggerSource: item.triggerSource,
        reason: item.reason,
        status,
        message,
      });
      await recordBackgroundAlert(opts.dbPath, {
        kind: 'routine',
        severity: status === 'failed' ? 'critical' : status === 'warning' ? 'warning' : 'good',
        title: `Taksal Routine: ${item.routineName}`,
        body: `${message} (${item.reason})`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`routine #${item.routineId}: ${msg}`);
      await recordBackgroundAlert(opts.dbPath, {
        kind: 'routine',
        severity: 'critical',
        title: `Taksal Routine Error: ${item.routineName}`,
        body: msg,
      });
    }
  }

  return {
    ranAt: now.toISOString(),
    dryRun,
    spentTokens24h,
    dailyTokenCap,
    githubSynced,
    triggered,
    skipped,
    errors,
  };
}

/**
 * Start a lightweight background polling scheduler that ticks every `intervalSec` seconds
 * (default 60s) and optionally syncs GitHub Cockpit every `githubSyncEveryTicks` ticks (default 5).
 */
export function startBackgroundScheduler(opts: {
  readonly dbPath: string;
  readonly baseUrl: string;
  readonly intervalSec?: number;
  readonly syncGithub?: boolean;
  readonly githubSyncEveryTicks?: number;
  readonly dailyTokenCap?: number;
  readonly log?: (line: string) => void;
}): { readonly stop: () => void } {
  const intervalMs = Math.max(10_000, (opts.intervalSec ?? 60) * 1000);
  const githubEvery = Math.max(1, opts.githubSyncEveryTicks ?? 5);
  const log = opts.log ?? ((line: string) => console.log(`[taksal-scheduler] ${line}`));
  let tickCount = 0;
  let running = false;

  const execTick = async () => {
    if (running) return;
    running = true;
    tickCount += 1;
    try {
      const report = await runSchedulerTick({
        dbPath: opts.dbPath,
        baseUrl: opts.baseUrl,
        syncGithub: Boolean(opts.syncGithub) && tickCount % githubEvery === 0,
        dailyTokenCap: opts.dailyTokenCap,
      });
      if (report.triggered.length > 0 || report.githubSynced || report.errors.length > 0) {
        log(
          `tick #${tickCount}: triggered=${report.triggered.length}, skipped=${report.skipped.length}, githubSynced=${report.githubSynced}, errors=${report.errors.length}`,
        );
      }
    } catch (err) {
      log(`tick #${tickCount} error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void execTick();
  }, intervalMs);
  timer.unref?.();

  return {
    stop() {
      clearInterval(timer);
    },
  };
}
