/**
 * Taksal Token Efficiency, Prompt-Cache Accounting & Role-Aware Model Tiering Engine.
 *
 * Cuts real coding-agent token spend without sacrificing code visibility:
 * - Automatic stale tool-output pruning (`pruneStaleToolHistory`): replaces verbose
 *   read_file / run_shell / tool payloads older than `keepRecentTurns` with 1-line stubs
 *   while preserving the full transcript in SQLite for human review.
 * - Split token accounting (`input_tokens`, `cached_tokens`, `output_tokens`) with
 *   per-model USD pricing and 90% prompt-cache discount.
 * - Role-based model tier routing (`researcher` / `reviewer` prefer `fast` tier;
 *   `lead` / `coder` prefer `flagship` / `balanced`).
 * - Auto-compaction threshold check and hard per-session token budget guard.
 */
import { estimateModelCost } from '@mistriwork/mistri/agents';
import { estimateTokens } from './skills.ts';

export type ProviderTier = 'flagship' | 'balanced' | 'fast';

export interface PrunableHistoryMessage {
  readonly role: string;
  readonly content: string;
  readonly tool_name?: string | null;
}

export interface PruneHistoryResult {
  readonly history: Array<{ readonly role: 'user' | 'assistant'; readonly content: string }>;
  readonly prunedCount: number;
  readonly tokensSaved: number;
}

/**
 * Prune bulky tool/code blobs from older turns before building LLM history so
 * multi-turn coding sessions avoid resending stale file/log dumps on every prompt.
 */
export function pruneStaleToolHistory(
  messages: readonly PrunableHistoryMessage[],
  opts?: { readonly keepRecent?: number; readonly maxOldChars?: number },
): PruneHistoryResult {
  const keepRecent = opts?.keepRecent ?? 4;
  const maxOldChars = opts?.maxOldChars ?? 420;
  const cutoff = Math.max(0, messages.length - keepRecent);

  let prunedCount = 0;
  let tokensSaved = 0;
  const history: Array<{ readonly role: 'user' | 'assistant'; readonly content: string }> = [];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role !== 'user' && m.role !== 'assistant') continue;

    const isOld = i < cutoff;
    const hasHeavyBody = m.content.length > maxOldChars;
    const isToolHeavy = Boolean(m.tool_name) || m.content.includes('```') || m.content.includes('diff --git');

    if (isOld && hasHeavyBody && isToolHeavy) {
      const firstLine = m.content.split('\n').find((l) => l.trim().length > 0)?.trim().slice(0, 140) ?? 'earlier output';
      const origTokens = estimateTokens(m.content);
      const stub = `[Pruned ${m.tool_name || m.role} output · ${origTokens} tok saved] ${firstLine}… (re-read file or diff if needed)`;
      const saved = Math.max(0, origTokens - estimateTokens(stub));
      prunedCount += 1;
      tokensSaved += saved;
      history.push({ role: m.role, content: stub });
    } else {
      history.push({ role: m.role, content: m.content });
    }
  }

  return { history, prunedCount, tokensSaved };
}

export interface ModelPricingPerMillion {
  readonly input: number;
  readonly cachedInput: number;
  readonly output: number;
}

export function getModelPricing(modelId?: string | null): ModelPricingPerMillion {
  const m = (modelId ?? '').toLowerCase();
  if (m.includes('opus')) return { input: 15, cachedInput: 1.5, output: 75 };
  if (m.includes('haiku') || m.includes('mini') || m.includes('flash')) return { input: 0.4, cachedInput: 0.04, output: 1.6 };
  if (m.includes('gemini-2.5-pro')) return { input: 1.25, cachedInput: 0.125, output: 10 };
  if (m.includes('gpt-5') || m.includes('codex')) return { input: 2.5, cachedInput: 0.25, output: 10 };
  // Default: Claude Sonnet 4.6 class
  return { input: 3, cachedInput: 0.3, output: 15 };
}

/** Calculate accurate USD cost from split input / cached / output tokens via Mistri 1.7.0 `estimateModelCost`. */
export function estimateSplitTokenCost(opts: {
  readonly inputTokens: number;
  readonly cachedTokens: number;
  readonly outputTokens: number;
  readonly modelId?: string | null;
}): number {
  const modelKey = (opts.modelId ?? 'claude-sonnet-4-6').trim() || 'claude-sonnet-4-6';
  const pricing = getModelPricing(modelKey);
  const usd = estimateModelCost(
    modelKey,
    {
      inputTokens: Math.max(0, opts.inputTokens),
      cachedInputTokens: Math.max(0, opts.cachedTokens),
      outputTokens: Math.max(0, opts.outputTokens),
    },
    {
      [modelKey]: {
        inputPerMillion: pricing.input,
        cachedInputPerMillion: pricing.cachedInput,
        outputPerMillion: pricing.output,
      },
    },
  );
  return Math.round(usd * 10_000) / 10_000;
}

/** Split a turn's token count into input / cached / output using deterministic cache-prefix estimation when provider splits aren't returned verbatim. */
export function deriveTurnTokenSplit(opts: {
  readonly totalTokens: number;
  readonly promptChars: number;
  readonly outputChars: number;
  readonly prefixChars: number;
  readonly turnIndex: number;
}): { readonly inputTokens: number; readonly cachedTokens: number; readonly outputTokens: number } {
  const estOut = Math.max(24, Math.ceil(opts.outputChars / 4));
  const total = Math.max(opts.totalTokens, estOut + Math.ceil(opts.promptChars / 4));
  const outputTokens = Math.min(total, estOut);
  const inputTokens = Math.max(0, total - outputTokens);
  // Turn 1 warms the deterministic prefix cache; turns 2+ hit the stable System + Skills + Pinned prefix (~75-85% of prefix).
  const prefixTokens = Math.ceil(opts.prefixChars / 4);
  const cachedTokens =
    opts.turnIndex >= 1 && inputTokens > 0
      ? Math.min(Math.floor(inputTokens * 0.85), Math.floor(prefixTokens * 0.85 + inputTokens * 0.35))
      : 0;
  return { inputTokens, cachedTokens, outputTokens };
}

export function computeCacheHitPct(inputTokens: number, cachedTokens: number): number {
  if (!inputTokens || inputTokens <= 0) return 0;
  return Math.min(100, Math.round((Math.max(0, cachedTokens) / inputTokens) * 100));
}

export interface TieredAccountLike {
  readonly id: number;
  readonly status: string;
  readonly priority: number;
  readonly tier?: string | null;
  readonly model_id: string;
}

/** Pick the most cost-effective ready account for a given sub-agent role (fast tier for read-only researcher/reviewer). */
export function selectAccountForRole<T extends TieredAccountLike>(opts: {
  readonly accounts: readonly T[];
  readonly role: string;
  readonly preferredAccountId?: number | null;
}): T | undefined {
  const ready = opts.accounts
    .filter((a) => a.status === 'ready')
    .sort((a, b) => a.priority - b.priority);
  if (ready.length === 0) return undefined;

  if (opts.role === 'researcher' || opts.role === 'reviewer') {
    const fast = ready.find(
      (a) =>
        a.tier === 'fast' ||
        /haiku|flash|mini/i.test(a.model_id),
    );
    if (fast) return fast;
  }

  if (opts.preferredAccountId != null) {
    const pref = ready.find((a) => a.id === opts.preferredAccountId);
    if (pref) return pref;
  }

  return ready[0];
}

export function checkSessionBudget(opts: {
  readonly tokensUsed: number;
  readonly tokenBudget: number | null | undefined;
}): { readonly exceeded: boolean; readonly remaining: number; readonly pct: number } {
  const budget = opts.tokenBudget && opts.tokenBudget > 0 ? opts.tokenBudget : 250_000;
  const used = Math.max(0, opts.tokensUsed);
  const remaining = Math.max(0, budget - used);
  const pct = Math.min(100, Math.round((used / budget) * 100));
  return { exceeded: used >= budget, remaining, pct };
}

export interface CommandTelemetryEntry {
  readonly commandId: string;
  readonly calls: number;
  readonly refusals: number;
  readonly totalDurationMs: number;
  readonly lastRunAt: string;
}

const commandTelemetryMap = new Map<string, CommandTelemetryEntry>();

/** Record strictly zero-PII command execution telemetry (command ID, latency, refusal count). */
export function recordCommandTelemetry(input: {
  readonly commandId: string;
  readonly durationMs: number;
  readonly refused?: boolean;
}): void {
  const id = input.commandId.slice(0, 64);
  const prev = commandTelemetryMap.get(id);
  commandTelemetryMap.set(id, {
    commandId: id,
    calls: (prev?.calls ?? 0) + 1,
    refusals: (prev?.refusals ?? 0) + (input.refused ? 1 : 0),
    totalDurationMs: (prev?.totalDurationMs ?? 0) + Math.max(0, Math.round(input.durationMs)),
    lastRunAt: new Date().toISOString(),
  });
}

export function getCommandTelemetrySnapshot(): {
  readonly totalCalls: number;
  readonly totalRefusals: number;
  readonly commands: readonly CommandTelemetryEntry[];
} {
  const commands = [...commandTelemetryMap.values()].sort((a, b) => b.calls - a.calls);
  const totalCalls = commands.reduce((s, c) => s + c.calls, 0);
  const totalRefusals = commands.reduce((s, c) => s + c.refusals, 0);
  return { totalCalls, totalRefusals, commands };
}
