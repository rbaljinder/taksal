/**
 * Cost, Efficiency & Provider Intelligence Rollups + Repo-Native Smart Routing (`server/analytics.ts`).
 *
 * Wave 31:
 * - Aggregates workspace-wide token spend, prompt-cache savings, model/provider breakdown,
 *   daily burn series, and Mistri command telemetry.
 * - Persists repo-native Smart Routing policies in `.taksal/routing.json` with 3 presets
 *   (`balanced`, `max_quality`, `low_cost`) and automatic budget step-down resolution.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { estimateSplitTokenCost, getCommandTelemetrySnapshot, type ProviderTier } from './efficiency.ts';

export type RoutingPreset = 'balanced' | 'max_quality' | 'low_cost';

export interface RoutingRoleTiers {
  readonly lead: ProviderTier;
  readonly coder: ProviderTier;
  readonly researcher: ProviderTier;
  readonly reviewer: ProviderTier;
}

export interface SmartRoutingPolicy {
  readonly preset: RoutingPreset;
  readonly roleTiers: RoutingRoleTiers;
  readonly budgetStepDownPct: number;
  readonly dailyUsdCap: number;
  readonly updatedAt: string;
}

export const ROUTING_PRESETS: Record<
  RoutingPreset,
  { readonly roleTiers: RoutingRoleTiers; readonly budgetStepDownPct: number; readonly dailyUsdCap: number; readonly description: string }
> = {
  balanced: {
    roleTiers: { lead: 'flagship', coder: 'balanced', researcher: 'fast', reviewer: 'fast' },
    budgetStepDownPct: 80,
    dailyUsdCap: 25,
    description: 'Flagship lead planning, balanced coding, fast research & diff review.',
  },
  max_quality: {
    roleTiers: { lead: 'flagship', coder: 'flagship', researcher: 'balanced', reviewer: 'balanced' },
    budgetStepDownPct: 95,
    dailyUsdCap: 75,
    description: 'Flagship reasoning across lead & coder turns with high step-down ceiling.',
  },
  low_cost: {
    roleTiers: { lead: 'balanced', coder: 'fast', researcher: 'fast', reviewer: 'fast' },
    budgetStepDownPct: 60,
    dailyUsdCap: 8,
    description: 'Fast-tier coding & triage with aggressive 60% budget step-down guard.',
  },
};

export function defaultRoutingPolicy(preset: RoutingPreset = 'balanced'): SmartRoutingPolicy {
  const base = ROUTING_PRESETS[preset] ?? ROUTING_PRESETS.balanced;
  return {
    preset,
    roleTiers: { ...base.roleTiers },
    budgetStepDownPct: base.budgetStepDownPct,
    dailyUsdCap: base.dailyUsdCap,
    updatedAt: new Date().toISOString(),
  };
}

function validTier(raw: unknown, fallback: ProviderTier): ProviderTier {
  return raw === 'flagship' || raw === 'balanced' || raw === 'fast' ? raw : fallback;
}

function validPreset(raw: unknown): RoutingPreset {
  return raw === 'max_quality' || raw === 'low_cost' ? raw : 'balanced';
}

export async function loadRoutingPolicy(repoDir: string): Promise<SmartRoutingPolicy> {
  const filePath = resolve(repoDir, '.taksal', 'routing.json');
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const preset = validPreset(parsed.preset);
    const base = ROUTING_PRESETS[preset];
    const rt = (parsed.roleTiers ?? {}) as Record<string, unknown>;
    return {
      preset,
      roleTiers: {
        lead: validTier(rt.lead, base.roleTiers.lead),
        coder: validTier(rt.coder, base.roleTiers.coder),
        researcher: validTier(rt.researcher, base.roleTiers.researcher),
        reviewer: validTier(rt.reviewer, base.roleTiers.reviewer),
      },
      budgetStepDownPct: Math.min(100, Math.max(20, Number(parsed.budgetStepDownPct ?? base.budgetStepDownPct) || base.budgetStepDownPct)),
      dailyUsdCap: Math.min(10_000, Math.max(0.5, Number(parsed.dailyUsdCap ?? base.dailyUsdCap) || base.dailyUsdCap)),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return defaultRoutingPolicy('balanced');
  }
}

export async function saveRoutingPolicy(
  repoDir: string,
  patch: {
    readonly preset?: RoutingPreset;
    readonly dailyUsdCap?: number;
    readonly budgetStepDownPct?: number;
    readonly roleTiers?: Partial<RoutingRoleTiers>;
  },
): Promise<{ readonly policy: SmartRoutingPolicy; readonly filePath: string }> {
  const existing = await loadRoutingPolicy(repoDir);
  const nextPreset = patch.preset ? validPreset(patch.preset) : existing.preset;
  const presetDefaults = ROUTING_PRESETS[nextPreset];
  const presetChanged = patch.preset !== undefined && patch.preset !== existing.preset;

  const nextRoleTiers: RoutingRoleTiers = {
    lead: validTier(patch.roleTiers?.lead, presetChanged ? presetDefaults.roleTiers.lead : existing.roleTiers.lead),
    coder: validTier(patch.roleTiers?.coder, presetChanged ? presetDefaults.roleTiers.coder : existing.roleTiers.coder),
    researcher: validTier(
      patch.roleTiers?.researcher,
      presetChanged ? presetDefaults.roleTiers.researcher : existing.roleTiers.researcher,
    ),
    reviewer: validTier(
      patch.roleTiers?.reviewer,
      presetChanged ? presetDefaults.roleTiers.reviewer : existing.roleTiers.reviewer,
    ),
  };

  const rawStepDown =
    typeof patch.budgetStepDownPct === 'number' && Number.isFinite(patch.budgetStepDownPct)
      ? patch.budgetStepDownPct
      : presetChanged
        ? presetDefaults.budgetStepDownPct
        : existing.budgetStepDownPct;
  const rawDailyCap =
    typeof patch.dailyUsdCap === 'number' && Number.isFinite(patch.dailyUsdCap)
      ? patch.dailyUsdCap
      : presetChanged
        ? presetDefaults.dailyUsdCap
        : existing.dailyUsdCap;

  const policy: SmartRoutingPolicy = {
    preset: nextPreset,
    roleTiers: nextRoleTiers,
    budgetStepDownPct: Math.min(100, Math.max(20, Math.round(rawStepDown))),
    dailyUsdCap: Math.round(Math.min(10_000, Math.max(0.5, rawDailyCap)) * 100) / 100,
    updatedAt: new Date().toISOString(),
  };

  const taksalDir = resolve(repoDir, '.taksal');
  await mkdir(taksalDir, { recursive: true });
  const absPath = join(taksalDir, 'routing.json');
  await writeFile(absPath, `${JSON.stringify(policy, null, 2)}\n`, 'utf8');
  return { policy, filePath: '.taksal/routing.json' };
}

function stepDownTier(tier: ProviderTier): ProviderTier {
  if (tier === 'flagship') return 'balanced';
  return 'fast';
}

/**
 * Resolve the effective model tier for a turn based on agent role + budget/daily-cap step-down guards.
 */
export function resolveRoutedTierForTurn(opts: {
  readonly policy: SmartRoutingPolicy;
  readonly role: string;
  readonly sessionTokensUsed: number;
  readonly sessionTokenBudget: number;
  readonly dailySpendUsd?: number;
}): { readonly tier: ProviderTier; readonly steppedDown: boolean; readonly reason: string } {
  const roleKey = (
    opts.role === 'lead' || opts.role === 'coder' || opts.role === 'researcher' || opts.role === 'reviewer'
      ? opts.role
      : 'coder'
  ) as keyof RoutingRoleTiers;
  const baseTier = opts.policy.roleTiers[roleKey];

  if (typeof opts.dailySpendUsd === 'number' && opts.policy.dailyUsdCap > 0 && opts.dailySpendUsd >= opts.policy.dailyUsdCap) {
    const next = stepDownTier(baseTier);
    return {
      tier: next,
      steppedDown: next !== baseTier,
      reason: `Daily USD cap ($${opts.policy.dailyUsdCap.toFixed(2)}) reached → ${next} tier`,
    };
  }

  if (opts.sessionTokenBudget > 0) {
    const pct = (opts.sessionTokensUsed / opts.sessionTokenBudget) * 100;
    if (pct >= opts.policy.budgetStepDownPct) {
      const next = stepDownTier(baseTier);
      return {
        tier: next,
        steppedDown: next !== baseTier,
        reason: `Session budget at ${Math.round(pct)}% (≥${opts.policy.budgetStepDownPct}%) → ${next} tier`,
      };
    }
  }

  return {
    tier: baseTier,
    steppedDown: false,
    reason: `${opts.policy.preset} policy (${roleKey} → ${baseTier})`,
  };
}

export interface DailyBurnPoint {
  readonly date: string;
  readonly tokens: number;
  readonly sessions: number;
  readonly estimatedUsd: number;
}

export interface ModelBreakdownRow {
  readonly model: string;
  readonly messages: number;
  readonly tokens: number;
  readonly cachedTokens: number;
  readonly estimatedUsd: number;
}

export interface ProviderRollupRow {
  readonly name: string;
  readonly provider: string;
  readonly modelId: string;
  readonly tier: string;
  readonly status: string;
  readonly requestsUsed: number;
  readonly tokensUsed: number;
}

export interface WorkspaceAnalyticsReport {
  readonly days: number;
  readonly generatedAt: string;
  readonly totals: {
    readonly sessions: number;
    readonly activeSessions: number;
    readonly turns: number;
    readonly tokensUsed: number;
    readonly inputTokens: number;
    readonly cachedTokens: number;
    readonly outputTokens: number;
    readonly tokensSaved: number;
    readonly cacheHitPct: number;
    readonly estimatedUsd: number;
    readonly routineRuns: number;
    readonly toolCalls: number;
    readonly pendingApprovals: number;
  };
  readonly daily: readonly DailyBurnPoint[];
  readonly models: readonly ModelBreakdownRow[];
  readonly providers: readonly ProviderRollupRow[];
  readonly topCommands: readonly { readonly commandId: string; readonly calls: number; readonly avgMs: number }[];
}

export interface AnalyticsRowInputs {
  readonly days: number;
  readonly sessions: readonly {
    readonly status: string;
    readonly archived?: boolean | number | null;
    readonly turns_count?: number | null;
    readonly tokens_used?: number | null;
    readonly input_tokens?: number | null;
    readonly cached_tokens?: number | null;
    readonly output_tokens?: number | null;
    readonly tokens_saved?: number | null;
    readonly estimated_cost_usd?: number | null;
    readonly updated_at?: string | null;
    readonly created_at?: string | null;
  }[];
  readonly messages: readonly {
    readonly model_used?: string | null;
    readonly tokens?: number | null;
    readonly input_tokens?: number | null;
    readonly cached_tokens?: number | null;
    readonly output_tokens?: number | null;
    readonly created_at?: string | null;
  }[];
  readonly providers: readonly {
    readonly name: string;
    readonly provider: string;
    readonly model_id: string;
    readonly tier: string;
    readonly status: string;
    readonly requests_used?: number | null;
    readonly tokens_used?: number | null;
  }[];
  readonly routineRunsCount: number;
  readonly toolCallsCount: number;
  readonly pendingApprovalsCount: number;
}

function isoDateKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = String(raw).match(/^(\d{4}-\d{2}-\d{2})/);
  return m?.[1] ?? null;
}

export function computeWorkspaceAnalyticsFromRows(input: AnalyticsRowInputs): WorkspaceAnalyticsReport {
  const days = Math.min(90, Math.max(1, Math.round(input.days || 7)));

  let activeSessions = 0;
  let turns = 0;
  let tokensUsed = 0;
  let inputTokens = 0;
  let cachedTokens = 0;
  let outputTokens = 0;
  let tokensSaved = 0;
  let estimatedUsd = 0;

  const dayMap = new Map<string, { tokens: number; sessions: number; estimatedUsd: number }>();
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86_400_000);
    const key = d.toISOString().slice(0, 10);
    dayMap.set(key, { tokens: 0, sessions: 0, estimatedUsd: 0 });
  }

  for (const s of input.sessions) {
    if (!s.archived && s.status !== 'completed' && s.status !== 'failed' && s.status !== 'stopped') {
      activeSessions += 1;
    }
    const tok = Number(s.tokens_used ?? 0);
    const cost = Number(s.estimated_cost_usd ?? 0);
    turns += Number(s.turns_count ?? 0);
    tokensUsed += tok;
    inputTokens += Number(s.input_tokens ?? 0);
    cachedTokens += Number(s.cached_tokens ?? 0);
    outputTokens += Number(s.output_tokens ?? 0);
    tokensSaved += Number(s.tokens_saved ?? 0);
    estimatedUsd += cost;

    const key = isoDateKey(s.updated_at ?? s.created_at);
    if (key && dayMap.has(key)) {
      const bucket = dayMap.get(key)!;
      bucket.tokens += tok;
      bucket.sessions += 1;
      bucket.estimatedUsd = Math.round((bucket.estimatedUsd + cost) * 10_000) / 10_000;
    }
  }

  const cacheDenom = Math.max(1, inputTokens + cachedTokens || tokensUsed);
  const cacheHitPct = tokensUsed > 0 ? Math.min(100, Math.round((cachedTokens / cacheDenom) * 100)) : 0;

  // Model breakdown from messages
  const modelMap = new Map<string, { messages: number; tokens: number; cachedTokens: number; estimatedUsd: number }>();
  for (const m of input.messages) {
    const model = (m.model_used ?? '').trim();
    if (!model) continue;
    const tok = Number(m.tokens ?? 0);
    const inTok = Number(m.input_tokens ?? 0);
    const cTok = Number(m.cached_tokens ?? 0);
    const outTok = Number(m.output_tokens ?? 0);
    const cost = estimateSplitTokenCost({
      modelId: model,
      inputTokens: inTok > 0 ? inTok : Math.round(tok * 0.7),
      cachedTokens: cTok,
      outputTokens: outTok > 0 ? outTok : Math.round(tok * 0.3),
    });
    const prev = modelMap.get(model) ?? { messages: 0, tokens: 0, cachedTokens: 0, estimatedUsd: 0 };
    prev.messages += 1;
    prev.tokens += tok;
    prev.cachedTokens += cTok;
    prev.estimatedUsd = Math.round((prev.estimatedUsd + cost) * 10_000) / 10_000;
    modelMap.set(model, prev);
  }

  // Fallback to provider accounts when messages don't carry model_used yet
  if (modelMap.size === 0) {
    for (const p of input.providers) {
      const tok = Number(p.tokens_used ?? 0);
      if (tok <= 0 && Number(p.requests_used ?? 0) <= 0) continue;
      modelMap.set(p.model_id, {
        messages: Number(p.requests_used ?? 0),
        tokens: tok,
        cachedTokens: 0,
        estimatedUsd: estimateSplitTokenCost({
          modelId: p.model_id,
          inputTokens: Math.round(tok * 0.75),
          cachedTokens: 0,
          outputTokens: Math.round(tok * 0.25),
        }),
      });
    }
  }

  const models: ModelBreakdownRow[] = [...modelMap.entries()]
    .map(([model, v]) => ({ model, ...v }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 8);

  const providers: ProviderRollupRow[] = input.providers.map((p) => ({
    name: p.name,
    provider: p.provider,
    modelId: p.model_id,
    tier: p.tier,
    status: p.status,
    requestsUsed: Number(p.requests_used ?? 0),
    tokensUsed: Number(p.tokens_used ?? 0),
  }));

  const telemetry = getCommandTelemetrySnapshot();
  const topCommands = [...telemetry.commands]
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 6)
    .map((c) => ({
      commandId: c.commandId,
      calls: c.calls,
      avgMs: c.calls > 0 ? Math.round(c.totalDurationMs / c.calls) : 0,
    }));

  return {
    days,
    generatedAt: new Date().toISOString(),
    totals: {
      sessions: input.sessions.length,
      activeSessions,
      turns,
      tokensUsed,
      inputTokens,
      cachedTokens,
      outputTokens,
      tokensSaved,
      cacheHitPct,
      estimatedUsd: Math.round(estimatedUsd * 10_000) / 10_000,
      routineRuns: input.routineRunsCount,
      toolCalls: input.toolCallsCount,
      pendingApprovals: input.pendingApprovalsCount,
    },
    daily: [...dayMap.entries()].map(([date, v]) => ({ date, ...v })),
    models,
    providers,
    topCommands,
  };
}

/**
 * Direct SQLite workspace analytics rollup for standalone CLI (`taksal stats`).
 */
export function computeWorkspaceAnalytics(dbPath: string, days = 7): WorkspaceAnalyticsReport {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const sessions = db
      .prepare(
        `SELECT status, archived, turns_count, tokens_used, input_tokens, cached_tokens,
                output_tokens, tokens_saved, estimated_cost_usd, updated_at, created_at
         FROM session`,
      )
      .all() as unknown as AnalyticsRowInputs['sessions'];
    const messages = db
      .prepare(
        `SELECT model_used, tokens, input_tokens, cached_tokens, output_tokens, created_at
         FROM message
         WHERE model_used IS NOT NULL AND model_used != ''
         LIMIT 5000`,
      )
      .all() as unknown as AnalyticsRowInputs['messages'];
    const providers = db
      .prepare(
        `SELECT name, provider, model_id, tier, status, requests_used, tokens_used
         FROM provider_account
         ORDER BY priority ASC`,
      )
      .all() as unknown as AnalyticsRowInputs['providers'];
    const routineRunsRow = db.prepare('SELECT COUNT(*) AS n FROM routine_run').get() as { n?: number } | undefined;
    const toolCallsRow = db.prepare('SELECT COUNT(*) AS n FROM tool_call').get() as { n?: number } | undefined;
    const approvalsRow = db
      .prepare("SELECT COUNT(*) AS n FROM approval WHERE status = 'pending'")
      .get() as { n?: number } | undefined;

    return computeWorkspaceAnalyticsFromRows({
      days,
      sessions,
      messages,
      providers,
      routineRunsCount: Number(routineRunsRow?.n ?? 0),
      toolCallsCount: Number(toolCallsRow?.n ?? 0),
      pendingApprovalsCount: Number(approvalsRow?.n ?? 0),
    });
  } finally {
    db.close();
  }
}
