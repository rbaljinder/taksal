/**
 * Engineering Digest Report Generator (`server/digest.ts`).
 *
 * Wave 50.3: Generates structured daily/weekly engineering digests (Markdown + CSV)
 * covering completed sessions, merged/open PRs, verification pass rate, token spend,
 * and prompt-cache savings — downloadable from Analytics or deliverable to Slack/Teams.
 */

export interface DigestInput {
  readonly windowDays: number;
  readonly generatedAtIso?: string;
  readonly sessions: readonly {
    readonly title: string;
    readonly status: string;
    readonly tokensUsed: number;
    readonly cachedTokens: number;
    readonly estimatedCostUsd: number;
    readonly updatedAt?: string | null;
  }[];
  readonly prs: readonly {
    readonly repoSlug: string;
    readonly prNumber: number;
    readonly title: string;
    readonly state: string;
    readonly ciStatus: string;
  }[];
  readonly verifications: readonly {
    readonly status: string;
    readonly passedChecks: number;
    readonly totalChecks: number;
  }[];
}

export interface EngineeringDigestReport {
  readonly windowDays: number;
  readonly generatedAt: string;
  readonly totalSessions: number;
  readonly completedSessions: number;
  readonly totalTokens: number;
  readonly cacheHitPct: number;
  readonly totalSpendUsd: number;
  readonly mergedPrs: number;
  readonly openPrs: number;
  readonly verifyPassRatePct: number;
  readonly markdown: string;
  readonly csv: string;
}

export function buildEngineeringDigest(input: DigestInput): EngineeringDigestReport {
  const generatedAt = input.generatedAtIso ?? new Date().toISOString();
  const totalSessions = input.sessions.length;
  const completedSessions = input.sessions.filter((s) => s.status === 'completed' || s.status === 'idle').length;
  const totalTokens = input.sessions.reduce((acc, s) => acc + Math.max(0, s.tokensUsed || 0), 0);
  const totalCached = input.sessions.reduce((acc, s) => acc + Math.max(0, s.cachedTokens || 0), 0);
  const cacheHitPct = totalTokens > 0 ? Math.min(100, Math.round((totalCached / totalTokens) * 100)) : 0;
  const totalSpendUsd = Math.round(input.sessions.reduce((acc, s) => acc + Math.max(0, s.estimatedCostUsd || 0), 0) * 10_000) / 10_000;

  const mergedPrs = input.prs.filter((p) => p.state === 'merged').length;
  const openPrs = input.prs.filter((p) => p.state === 'open').length;

  const passedVerifies = input.verifications.filter((v) => v.status === 'passed').length;
  const verifyPassRatePct =
    input.verifications.length > 0 ? Math.round((passedVerifies / input.verifications.length) * 100) : 100;

  const markdown = [
    `# Taksal Engineering Digest (Last ${input.windowDays}d)`,
    `_Generated ${generatedAt.slice(0, 16).replace('T', ' ')} UTC_`,
    '',
    '## Executive Summary',
    `- **Sessions:** ${completedSessions}/${totalSessions} settled`,
    `- **GitHub PRs:** ${mergedPrs} merged · ${openPrs} open`,
    `- **Verification Pass Rate:** ${verifyPassRatePct}% (${passedVerifies}/${input.verifications.length} runs)`,
    `- **Token Efficiency:** ${(totalTokens / 1000).toFixed(1)}k tokens · **${cacheHitPct}%** cache hit · **$${totalSpendUsd.toFixed(4)}** est. spend`,
    '',
    ...(input.prs.length > 0
      ? [
          '## Pull Requests',
          '| PR | Title | State | CI |',
          '| --- | --- | --- | --- |',
          ...input.prs.slice(0, 15).map(
            (p) => `| \`${p.repoSlug}#${p.prNumber}\` | ${p.title.replace(/\|/g, '\\|')} | ${p.state} | ${p.ciStatus} |`,
          ),
          '',
        ]
      : []),
  ].join('\n');

  const csvRows = [
    'metric,value',
    `window_days,${input.windowDays}`,
    `total_sessions,${totalSessions}`,
    `completed_sessions,${completedSessions}`,
    `merged_prs,${mergedPrs}`,
    `open_prs,${openPrs}`,
    `verify_pass_rate_pct,${verifyPassRatePct}`,
    `total_tokens,${totalTokens}`,
    `cache_hit_pct,${cacheHitPct}`,
    `estimated_spend_usd,${totalSpendUsd.toFixed(4)}`,
  ];

  return {
    windowDays: input.windowDays,
    generatedAt,
    totalSessions,
    completedSessions,
    totalTokens,
    cacheHitPct,
    totalSpendUsd,
    mergedPrs,
    openPrs,
    verifyPassRatePct,
    markdown,
    csv: `${csvRows.join('\n')}\n`,
  };
}
