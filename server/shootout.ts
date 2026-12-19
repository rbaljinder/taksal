/**
 * Wave 88: Replay & Model Shootout Lab (`server/shootout.ts`).
 *
 * Replays any real coding task prompt across 2–3 models/providers in isolated parallel
 * worktrees, scoring each candidate on pass rate, diff cleanliness, latency, and cost,
 * and generating a self-contained Light/Dark HTML comparison report.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineAgentEval, runAgentEval } from '@mistriwork/mistri/agents';
import { buildCodingAgent, type PermissionMode } from './agent.ts';
import { createLocalCodingModel } from './providers.ts';
import { provisionWorktree } from './worktree.ts';

export interface ShootoutCandidateInput {
  readonly providerAccountId: number;
  readonly label: string;
  readonly provider: string;
  readonly modelId: string;
}

export interface ShootoutRawCandidateResult {
  readonly providerAccountId: number;
  readonly label: string;
  readonly provider: string;
  readonly modelId: string;
  readonly passed: boolean;
  readonly durationMs: number;
  readonly totalTokens: number;
  readonly estimatedCostUsd: number;
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly answerPreview: string;
  readonly diffPreview: string;
  readonly failures: readonly string[];
}

export interface ShootoutCandidateResult extends ShootoutRawCandidateResult {
  readonly score: number;
  readonly rank: number;
  readonly isWinner: boolean;
}

export interface ModelShootoutReport {
  readonly sessionId?: number;
  readonly sessionTitle: string;
  readonly prompt: string;
  readonly ranAt: string;
  readonly candidates: readonly ShootoutCandidateResult[];
  readonly winner: ShootoutCandidateResult | null;
  readonly summary: string;
}

/**
 * Pure deterministic 0–100 composite scorer for Model Shootout candidates:
 * - Pass status: 55 pts
 * - Diff cleanliness (concise non-empty or cleanly scoped patch): 20 pts
 * - Latency relative to fastest candidate: 15 pts
 * - Cost efficiency relative to cheapest candidate: 10 pts
 */
export function scoreShootoutCandidates(
  rawResults: readonly ShootoutRawCandidateResult[],
): ShootoutCandidateResult[] {
  if (rawResults.length === 0) return [];
  const minDuration = Math.max(1, Math.min(...rawResults.map((r) => Math.max(1, r.durationMs))));
  const minCost = Math.min(...rawResults.map((r) => Math.max(0, r.estimatedCostUsd)));

  const scored = rawResults.map((r) => {
    const passPts = r.passed ? 55 : 10;
    const churn = Math.max(0, r.insertions + r.deletions);
    const cleanPts =
      r.filesChanged === 0
        ? 14
        : churn <= 120
          ? 20
          : churn <= 350
            ? 16
            : Math.max(8, 20 - Math.floor(churn / 100));
    const speedRatio = minDuration / Math.max(1, r.durationMs);
    const speedPts = Math.round(Math.max(3, Math.min(15, speedRatio * 15)));
    const costPts =
      r.estimatedCostUsd <= 0.0001
        ? 10
        : Math.round(Math.max(2, Math.min(10, ((minCost + 0.0005) / (r.estimatedCostUsd + 0.0005)) * 10)));
    const score = Math.max(0, Math.min(100, passPts + cleanPts + speedPts + costPts));
    return { ...r, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.passed !== b.passed) return a.passed ? -1 : 1;
    if (a.durationMs !== b.durationMs) return a.durationMs - b.durationMs;
    return a.estimatedCostUsd - b.estimatedCostUsd;
  });

  return scored.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    isWinner: idx === 0,
  }));
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderShootoutHtmlReport(report: ModelShootoutReport): string {
  const rows = report.candidates
    .map(
      (c) => `<tr>
        <td>${c.isWinner ? '<strong>#1 ★</strong>' : `#${c.rank}`}</td>
        <td><strong>${escapeHtml(c.label)}</strong><div class="sub">${escapeHtml(c.provider)} · ${escapeHtml(c.modelId)}</div></td>
        <td><span class="pill ${c.passed ? 'ok' : 'bad'}">${c.passed ? 'PASS' : 'FAIL'}</span></td>
        <td class="num"><strong>${c.score}</strong>/100</td>
        <td class="num">${c.filesChanged} files (+${c.insertions}/-${c.deletions})</td>
        <td class="num">${c.durationMs} ms</td>
        <td class="num">${c.totalTokens.toLocaleString()}</td>
        <td class="num">$${c.estimatedCostUsd.toFixed(4)}</td>
      </tr>`,
    )
    .join('\n');

  const diffs = report.candidates
    .map(
      (c) => `<section class="card">
        <div class="card-head">
          <strong>#${c.rank} ${escapeHtml(c.label)}</strong>
          <span class="sub">${c.score}/100 · ${c.durationMs}ms · $${c.estimatedCostUsd.toFixed(4)}</span>
        </div>
        <p class="answer">${escapeHtml(c.answerPreview)}</p>
        ${c.diffPreview ? `<pre class="diff">${escapeHtml(c.diffPreview.slice(0, 4000))}</pre>` : ''}
      </section>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Taksal Model Shootout — ${escapeHtml(report.sessionTitle)}</title>
<style>
:root{--bg:#f8fafc;--surface:#fff;--line:#e2e8f0;--ink:#0f172a;--muted:#475569;--good:#15803d;--bad:#b91c1c;--accent:#2563eb;}
@media(prefers-color-scheme:dark){:root{--bg:#0b0d12;--surface:#131722;--line:#232a3a;--ink:#e5e7eb;--muted:#94a3b8;--good:#4ade80;--bad:#f87171;--accent:#60a5fa;}}
*{box-sizing:border-box}body{margin:0;padding:24px;font:13.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink)}
.wrap{max-width:1080px;margin:0 auto;display:flex;flex-direction:column;gap:16px}
h1{margin:0;font-size:20px;letter-spacing:-0.02em}.sub{font-size:11.5px;color:var(--muted);font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.prompt{padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface);white-space:pre-wrap}
table{width:100%;border-collapse:collapse;background:var(--surface);border:1px solid var(--line);border-radius:8px;overflow:hidden}
th,td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:left;font-size:12.5px}th{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
.num{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
.pill{display:inline-block;padding:2px 6px;border-radius:99px;font-size:10.5px;font-weight:700}.pill.ok{color:var(--good);border:1px solid var(--good)}.pill.bad{color:var(--bad);border:1px solid var(--bad)}
.card{border:1px solid var(--line);border-radius:8px;background:var(--surface);padding:12px 14px}.card-head{display:flex;justify-content:space-between;gap:8px;margin-bottom:6px}
.answer{margin:0 0 8px;color:var(--muted);font-size:12.5px}.diff{margin:0;padding:10px;border-radius:6px;background:var(--bg);border:1px solid var(--line);overflow:auto;font:11.5px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace}
</style>
</head>
<body>
<main class="wrap">
  <header>
    <h1>Model Shootout · ${escapeHtml(report.sessionTitle)}</h1>
    <div class="sub">${escapeHtml(report.ranAt)} · ${escapeHtml(report.summary)}</div>
  </header>
  <div class="prompt">${escapeHtml(report.prompt)}</div>
  <table>
    <thead><tr><th>Rank</th><th>Model</th><th>Result</th><th>Score</th><th>Diff</th><th>Latency</th><th>Tokens</th><th>Cost</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${diffs}
</main>
</body>
</html>`;
}

function estimateModelCostPer1kTokens(modelId: string): number {
  const m = modelId.toLowerCase();
  if (m.includes('flash') || m.includes('mini') || m.includes('haiku')) return 0.0008;
  if (m.includes('pro') || m.includes('sonnet')) return 0.003;
  if (m.includes('opus') || m.includes('gpt-5')) return 0.006;
  return 0.002;
}

function parseDiffStats(diffText: string): { filesChanged: number; insertions: number; deletions: number } {
  if (!diffText.trim()) return { filesChanged: 0, insertions: 0, deletions: 0 };
  let filesChanged = 0;
  let insertions = 0;
  let deletions = 0;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) filesChanged += 1;
    else if (line.startsWith('+') && !line.startsWith('+++')) insertions += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
  }
  return { filesChanged, insertions, deletions };
}

/**
 * Replay a prompt across up to 3 candidate models in isolated parallel worktrees.
 */
export async function runModelShootoutSuite(params: {
  readonly sessionId?: number;
  readonly sessionTitle: string;
  readonly prompt: string;
  readonly candidates: readonly ShootoutCandidateInput[];
  readonly permissionMode?: PermissionMode;
}): Promise<{ readonly report: ModelShootoutReport; readonly htmlReport: string }> {
  const picked = params.candidates.slice(0, 3);
  const effectiveCandidates: ShootoutCandidateInput[] =
    picked.length > 0
      ? [...picked]
      : [
          { providerAccountId: 1, label: 'Claude Sonnet 4.6', provider: 'anthropic', modelId: 'claude-sonnet-4-6' },
          { providerAccountId: 2, label: 'Gemini 2.5 Pro', provider: 'google', modelId: 'gemini-2.5-pro' },
        ];

  const scratchRoot = await mkdtemp(join(tmpdir(), 'taksal-shootout-'));
  try {
    const rawResults = await Promise.all(
      effectiveCandidates.map(async (cand, idx): Promise<ShootoutRawCandidateResult> => {
        const started = Date.now();
        const candRoot = join(scratchRoot, `cand-${idx}`);
        const provisioned = await provisionWorktree({
          repoPath: candRoot,
          repoSlug: `shootout-${idx}`,
          branch: `shootout/${cand.modelId.replace(/[^a-z0-9._-]+/gi, '-')}-${idx}`,
          baseBranch: 'main',
          worktreePath: join(candRoot, 'wt'),
        });

        const model = createLocalCodingModel(cand.modelId);
        const agent = buildCodingAgent({
          workspaceName: `Shootout ${cand.label}`,
          branch: `shootout/${idx}`,
          worktreePath: provisioned.worktreePath,
          agentRole: 'coder',
          permissionMode: params.permissionMode ?? 'auto',
          modelId: cand.modelId,
          steeringNotes: ['Keep changes minimal, verified, and concise.'],
        });

        const suite = defineAgentEval({
          name: `shootout-${cand.providerAccountId}`,
          agent,
          defaultPrincipal: { accountId: 'shootout-runner', roles: ['operator'] },
          cases: [
            {
              name: 'replay-task',
              prompt: params.prompt,
              expect: {
                grade(result: { text?: string; stopReason?: string }) {
                  if (!result.text || result.text.trim().length < 8) {
                    return 'Empty agent response.';
                  }
                  return true;
                },
              },
            },
          ],
        });

        const evalReport = await runAgentEval(suite, { model, sandbox: provisioned.sandbox });
        const caseRes = evalReport.cases[0];
        const durationMs = Math.max(1, Date.now() - started);
        const totalTokens = Math.max(120, caseRes?.totalTokens ?? 0);
        const estimatedCostUsd = Number(
          ((totalTokens / 1000) * estimateModelCostPer1kTokens(cand.modelId)).toFixed(6),
        );
        const diffRes = await provisioned.sandbox.exec('git diff').catch(() => ({ stdout: '' }));
        const diffText = typeof diffRes?.stdout === 'string' ? diffRes.stdout : '';
        const stats = parseDiffStats(diffText);
        const answerText = String(caseRes?.result?.text ?? '').trim();

        return {
          providerAccountId: cand.providerAccountId,
          label: cand.label,
          provider: cand.provider,
          modelId: cand.modelId,
          passed: Boolean(caseRes?.passed),
          durationMs,
          totalTokens,
          estimatedCostUsd,
          filesChanged: stats.filesChanged,
          insertions: stats.insertions,
          deletions: stats.deletions,
          answerPreview: answerText.slice(0, 320),
          diffPreview: diffText.slice(0, 3500),
          failures: caseRes?.failures ?? [],
        };
      }),
    );

    const ranked = scoreShootoutCandidates(rawResults);
    const winner = ranked[0] ?? null;
    const summary = winner
      ? `Winner: ${winner.label} (${winner.score}/100, ${winner.durationMs}ms, $${winner.estimatedCostUsd.toFixed(4)}) across ${ranked.length} models.`
      : 'No candidates evaluated.';

    const report: ModelShootoutReport = {
      sessionId: params.sessionId,
      sessionTitle: params.sessionTitle,
      prompt: params.prompt,
      ranAt: new Date().toISOString(),
      candidates: ranked,
      winner,
      summary,
    };

    return {
      report,
      htmlReport: renderShootoutHtmlReport(report),
    };
  } finally {
    await rm(scratchRoot, { recursive: true, force: true });
  }
}
