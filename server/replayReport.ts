/**
 * Shareable Self-Contained HTML & Markdown Session Replay Reports (`server/replayReport.ts`).
 *
 * Wave 30:
 * - Builds single-file, zero-dependency, dark/light-aware HTML PR Proof & Session Replay reports.
 * - Strictly escapes all untrusted text (titles, prompts, messages, file paths, verification details) to prevent XSS.
 * - Supports standalone SQLite loading via `loadSessionReplayFromSqlite` for headless `taksal export <sessionId>`.
 */
import { DatabaseSync } from 'node:sqlite';

export interface ReplayMessageEntry {
  readonly role: string;
  readonly content: string;
  readonly modelUsed?: string | null;
  readonly tokens?: number | null;
  readonly createdAt?: string | null;
}

export interface ReplayPlanStep {
  readonly position: number;
  readonly title: string;
  readonly status: string;
  readonly detail?: string | null;
}

export interface ReplayVerificationCheck {
  readonly kind: string;
  readonly name: string;
  readonly status: string;
  readonly detail: string;
}

export interface ReplayVerificationRun {
  readonly specPath: string;
  readonly status: string;
  readonly passedChecks: number;
  readonly totalChecks: number;
  readonly consoleErrors: number;
  readonly summary: string;
  readonly checks: readonly ReplayVerificationCheck[];
  readonly createdAt?: string | null;
}

export interface ReplayVisualSnapshot {
  readonly label: string;
  readonly viewport: string;
  readonly width: number;
  readonly height: number;
  readonly url: string;
  readonly imageDataUrl?: string | null;
}

export interface SessionReplayInput {
  readonly sessionId: number;
  readonly title: string;
  readonly status: string;
  readonly agentRole: string;
  readonly runtimeKind: string;
  readonly repoName: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly prUrl?: string | null;
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly turnsCount: number;
  readonly tokensUsed: number;
  readonly cachedTokens: number;
  readonly estimatedCostUsd: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly messages: readonly ReplayMessageEntry[];
  readonly planSteps: readonly ReplayPlanStep[];
  readonly verificationRuns: readonly ReplayVerificationRun[];
  readonly snapshots: readonly ReplayVisualSnapshot[];
  readonly unifiedDiff?: string | null;
}

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeDataImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(url.trim());
}

function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^https?:\/\/[^\s"'<>]+$/.test(url.trim());
}

function formatNum(n: number): string {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '0';
}

export function buildSessionReplayMarkdown(input: SessionReplayInput): string {
  const cacheHitPct =
    input.tokensUsed > 0 ? Math.min(100, Math.round((input.cachedTokens / input.tokensUsed) * 100)) : 0;
  const lines: string[] = [
    `# Taksal Session Replay · #${input.sessionId} ${input.title}`,
    '',
    `- **Repository:** \`${input.repoName}\` (\`${input.branch}\` ← \`${input.baseBranch}\`)`,
    `- **Status:** \`${input.status}\` · **Role:** \`${input.agentRole}\` · **Runtime:** \`${input.runtimeKind}\``,
    `- **Diff:** ${input.filesChanged} files (+${input.insertions} / -${input.deletions})`,
    `- **Efficiency:** ${input.turnsCount} turns · ${formatNum(input.tokensUsed)} tokens (${cacheHitPct}% cached) · $${input.estimatedCostUsd.toFixed(4)}`,
  ];
  if (input.prUrl) lines.push(`- **Pull Request:** ${input.prUrl}`);
  lines.push('');

  if (input.verificationRuns.length > 0) {
    const latest = input.verificationRuns[0];
    if (latest) {
      lines.push(`## Verification Proof (\`${latest.specPath}\`)`, '');
      lines.push(
        `- **Result:** \`${latest.status}\` · ${latest.passedChecks}/${latest.totalChecks} checks passed · ${latest.consoleErrors} console errors`,
      );
      if (latest.summary) lines.push(`- **Summary:** ${latest.summary}`);
      if (latest.checks.length > 0) {
        lines.push('', '| Status | Kind | Check | Detail |', '| --- | --- | --- | --- |');
        for (const c of latest.checks) {
          lines.push(`| ${c.status} | \`${c.kind}\` | ${c.name} | ${c.detail.replace(/\|/g, '\\|')} |`);
        }
      }
      lines.push('');
    }
  }

  if (input.planSteps.length > 0) {
    lines.push('## Execution Plan', '');
    for (const step of input.planSteps) {
      const box = step.status === 'completed' ? 'x' : ' ';
      lines.push(`- [${box}] **${step.title}** (\`${step.status}\`)${step.detail ? ` — ${step.detail}` : ''}`);
    }
    lines.push('');
  }

  lines.push('## Conversation Timeline', '');
  for (const m of input.messages) {
    const who = m.role === 'tool' ? 'Tool' : m.role === 'system' ? 'System'
      : m.role === 'user' ? 'User' : m.role === 'steer' ? 'Steer' : `Assistant${m.modelUsed ? ` (${m.modelUsed})` : ''}`;
    lines.push(`### ${who}`, '', m.content.trim(), '');
  }

  return lines.join('\n');
}

export function buildSessionReplayHtml(input: SessionReplayInput): string {
  const cacheHitPct =
    input.tokensUsed > 0 ? Math.min(100, Math.round((input.cachedTokens / input.tokensUsed) * 100)) : 0;

  const latestVerify = input.verificationRuns[0] ?? null;
  const visibleMessages = input.messages.filter((m) => m.role !== 'tool' && m.role !== 'system');
  const toolCount = input.messages.filter((m) => m.role === 'tool').length;

  const verifyHtml = latestVerify
    ? `<section class="card">
        <div class="sec-head">
          <h2>Verification Proof · <code>${escapeHtml(latestVerify.specPath)}</code></h2>
          <span class="pill pill-${escapeHtml(latestVerify.status)}">${escapeHtml(latestVerify.status)} · ${latestVerify.passedChecks}/${latestVerify.totalChecks}</span>
        </div>
        <p class="muted">${escapeHtml(latestVerify.summary)}</p>
        ${
          latestVerify.checks.length > 0
            ? `<table>
                <thead><tr><th>Status</th><th>Kind</th><th>Check</th><th>Detail</th></tr></thead>
                <tbody>
                  ${latestVerify.checks
                    .map(
                      (c) =>
                        `<tr><td><span class="pill pill-${escapeHtml(c.status)}">${escapeHtml(c.status)}</span></td><td><code>${escapeHtml(c.kind)}</code></td><td>${escapeHtml(c.name)}</td><td class="muted">${escapeHtml(c.detail)}</td></tr>`,
                    )
                    .join('')}
                </tbody>
              </table>`
            : ''
        }
      </section>`
    : '';

  const planHtml =
    input.planSteps.length > 0
      ? `<section class="card">
          <div class="sec-head">
            <h2>Execution Plan</h2>
            <span class="muted">${input.planSteps.filter((s) => s.status === 'completed').length}/${input.planSteps.length} completed</span>
          </div>
          <ul class="plan-list">
            ${input.planSteps
              .map(
                (s) =>
                  `<li><span class="pill pill-${escapeHtml(s.status)}">${escapeHtml(s.status)}</span> <strong>${escapeHtml(s.title)}</strong>${s.detail ? `<span class="muted"> — ${escapeHtml(s.detail)}</span>` : ''}</li>`,
              )
              .join('')}
          </ul>
        </section>`
      : '';

  const safeSnapshots = input.snapshots.filter((s) => isSafeDataImageUrl(s.imageDataUrl));
  const snapshotsHtml =
    safeSnapshots.length > 0
      ? `<section class="card">
          <div class="sec-head">
            <h2>Visual QA Captures (${safeSnapshots.length})</h2>
          </div>
          <div class="shot-grid">
            ${safeSnapshots
              .map(
                (s) => `<figure class="shot">
                  <img src="${escapeHtml(s.imageDataUrl ?? '')}" alt="${escapeHtml(s.label)}" />
                  <figcaption><strong>${escapeHtml(s.viewport)}</strong> · ${s.width}×${s.height} · ${escapeHtml(s.label)}</figcaption>
                </figure>`,
              )
              .join('')}
          </div>
        </section>`
      : '';

  const diffLines = (input.unifiedDiff ?? '')
    .split('\n')
    .slice(0, 600);
  const diffProofHtml =
    input.unifiedDiff && input.unifiedDiff.trim().length > 0
      ? `<section class="card">
          <div class="sec-head">
            <h2>Worktree Diff Proof</h2>
            <span class="muted">${input.filesChanged} files (+${input.insertions}/-${input.deletions})</span>
          </div>
          <pre class="diff-view">${diffLines
            .map((line) => {
              const cls = line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git')
                ? 'dl-file'
                : line.startsWith('@@')
                  ? 'dl-hunk'
                  : line.startsWith('+')
                    ? 'dl-add'
                    : line.startsWith('-')
                      ? 'dl-del'
                      : 'dl-ctx';
              return `<span class="dl ${cls}">${escapeHtml(line)}</span>`;
            })
            .join('\n')}</pre>
        </section>`
      : '';

  const timelineHtml = `<section class="card">
      <div class="sec-head">
        <h2>Decision &amp; Output Timeline</h2>
        <div class="filter-bar">
          <button type="button" class="fbtn active" data-filter="all">All (${visibleMessages.length})</button>
          <button type="button" class="fbtn" data-filter="user">Prompts</button>
          <button type="button" class="fbtn" data-filter="assistant">Assistant</button>
          <span class="muted">${toolCount} tool invocations</span>
        </div>
      </div>
      <div class="timeline">
        ${visibleMessages
          .map((m) => {
            const isUser = m.role === 'user' || m.role === 'steer';
            const badge = isUser
              ? m.role === 'steer'
                ? 'Steer'
                : 'Prompt'
              : m.modelUsed
                ? `Assistant · ${m.modelUsed}`
                : 'Assistant';
            return `<article class="msg ${isUser ? 'msg-user' : 'msg-assistant'}" data-role="${isUser ? 'user' : 'assistant'}">
              <div class="msg-meta">
                <strong>${escapeHtml(badge)}</strong>
                ${m.createdAt ? `<span class="muted">${escapeHtml(m.createdAt)}</span>` : ''}
              </div>
              <pre class="msg-body">${escapeHtml(m.content.trim())}</pre>
            </article>`;
          })
          .join('')}
      </div>
    </section>`;

  const prLinkHtml = isSafeHttpUrl(input.prUrl)
    ? `<a class="pr-link" href="${escapeHtml(input.prUrl ?? '')}" target="_blank" rel="noopener noreferrer">Open Pull Request ↗</a>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Taksal Replay #${input.sessionId} · ${escapeHtml(input.title)}</title>
  <style>
    :root {
      --bg: #0c0e12; --surface: #131720; --raised: #1a202c; --line: #273041;
      --ink: #ecf0f6; --muted: #93a0b4; --accent: #4c9aff;
      --good: #3fb950; --warn: #d29922; --bad: #f85149;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f6f8fa; --surface: #ffffff; --raised: #f0f3f7; --line: #d8dee8;
        --ink: #121721; --muted: #5a6577; --accent: #0969da;
        --good: #1a7f37; --warn: #9a6700; --bad: #cf222e;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--sans); font-size: 14px; line-height: 1.55; }
    .wrap { max-width: 980px; margin: 0 auto; padding: 28px 20px 48px; display: flex; flex-direction: column; gap: 16px; }
    header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; border-bottom: 1px solid var(--line); padding-bottom: 16px; }
    h1 { margin: 0 0 6px; font-size: 20px; letter-spacing: -0.02em; }
    h2 { margin: 0; font-size: 14px; font-weight: 600; }
    code { font-family: var(--mono); font-size: 12px; background: var(--raised); padding: 1px 5px; border-radius: 4px; }
    .muted { color: var(--muted); font-size: 12.5px; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; }
    .kpi { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; }
    .kpi span { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
    .kpi strong { font-size: 18px; font-family: var(--mono); font-variant-numeric: tabular-nums; }
    .card { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }
    .sec-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 99px; font-size: 11px; font-family: var(--mono); background: var(--raised); border: 1px solid var(--line); }
    .pill-passed, .pill-completed { color: var(--good); border-color: color-mix(in srgb, var(--good) 45%, var(--line)); }
    .pill-warning, .pill-in_progress { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); }
    .pill-failed, .pill-blocked { color: var(--bad); border-color: color-mix(in srgb, var(--bad) 45%, var(--line)); }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .plan-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 7px; }
    .timeline { display: flex; flex-direction: column; gap: 10px; }
    .msg { border: 1px solid var(--line); border-radius: 8px; padding: 11px 13px; background: var(--raised); }
    .msg-assistant { background: var(--surface); }
    .msg-meta { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 6px; font-size: 12px; }
    .msg-body { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: var(--sans); font-size: 13px; line-height: 1.55; }
    .shot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    .shot { margin: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--raised); }
    .shot img { display: block; width: 100%; height: auto; }
    .shot figcaption { padding: 8px 10px; font-size: 11.5px; color: var(--muted); }
    .pr-link { display: inline-flex; align-items: center; padding: 6px 12px; border-radius: 8px; background: var(--accent); color: #fff; text-decoration: none; font-size: 12.5px; font-weight: 500; }
    .filter-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .fbtn { font: 500 11.5px var(--sans); padding: 3px 9px; border-radius: 999px; border: 1px solid var(--line); background: var(--raised); color: var(--muted); cursor: pointer; }
    .fbtn.active { background: var(--ink); color: var(--bg); border-color: var(--ink); }
    .diff-view { margin: 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); font: 12px/1.5 var(--mono); overflow-x: auto; }
    .dl { display: block; padding: 0 4px; }
    .dl-file { font-weight: 600; color: var(--ink); padding-top: 6px; }
    .dl-hunk { color: var(--accent); }
    .dl-add { background: color-mix(in srgb, var(--good) 14%, transparent); color: var(--good); }
    .dl-del { background: color-mix(in srgb, var(--bad) 14%, transparent); color: var(--bad); }
    .dl-ctx { color: var(--muted); }
    footer { text-align: center; font-size: 11.5px; color: var(--muted); margin-top: 8px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>#${input.sessionId} · ${escapeHtml(input.title)}</h1>
        <div class="muted">
          <code>${escapeHtml(input.repoName)}</code> · <code>${escapeHtml(input.branch)}</code> ← <code>${escapeHtml(input.baseBranch)}</code>
          · ${escapeHtml(input.agentRole)} / ${escapeHtml(input.runtimeKind)}
          · <span class="pill pill-${escapeHtml(input.status)}">${escapeHtml(input.status)}</span>
        </div>
      </div>
      ${prLinkHtml}
    </header>

    <div class="kpis">
      <div class="kpi"><span>Changed Files</span><strong>${input.filesChanged} (+${input.insertions}/-${input.deletions})</strong></div>
      <div class="kpi"><span>Turns</span><strong>${input.turnsCount}</strong></div>
      <div class="kpi"><span>Tokens (${cacheHitPct}% cached)</span><strong>${formatNum(input.tokensUsed)}</strong></div>
      <div class="kpi"><span>Estimated Spend</span><strong>$${input.estimatedCostUsd.toFixed(4)}</strong></div>
    </div>

    ${verifyHtml}
    ${planHtml}
    ${diffProofHtml}
    ${snapshotsHtml}
    ${timelineHtml}

    <footer>Generated by Taksal PR Proof &amp; Session Replay · ${escapeHtml(input.updatedAt)}</footer>
  </div>
  <script>
    document.querySelectorAll('.fbtn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var filter = btn.getAttribute('data-filter');
        document.querySelectorAll('.fbtn').forEach(function (b) { b.classList.toggle('active', b === btn); });
        document.querySelectorAll('.timeline .msg').forEach(function (el) {
          var role = el.getAttribute('data-role');
          el.style.display = filter === 'all' || role === filter ? '' : 'none';
        });
      });
    });
  </script>
</body>
</html>`;
}

/**
 * Load a complete SessionReplayInput directly from Taksal's SQLite database (read-only).
 */
export function loadSessionReplayFromSqlite(dbPath: string, sessionId: number): SessionReplayInput | null {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const row = db
      .prepare(
        `SELECT s.id, s.title, s.status, s.agent_role, s.runtime_kind, s.turns_count,
                s.tokens_used, s.cached_tokens, s.estimated_cost_usd, s.created_at, s.updated_at,
                w.branch, w.base_branch, w.pr_url, w.files_changed, w.insertions, w.deletions,
                r.name AS repo_name
         FROM session s
         JOIN workspace w ON w.id = s.workspace_id
         JOIN repository r ON r.id = w.repository_id
         WHERE s.id = ?`,
      )
      .get(sessionId) as Record<string, unknown> | undefined;

    if (!row) return null;

    const messages = db
      .prepare(
        `SELECT role, content, model_used, tokens, created_at
         FROM message
         WHERE session_id = ?
         ORDER BY id ASC
         LIMIT 200`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;

    const planSteps = db
      .prepare(
        `SELECT position, title, status, detail
         FROM plan_step
         WHERE session_id = ?
         ORDER BY position ASC`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;

    const verRuns = db
      .prepare(
        `SELECT spec_path, status, passed_checks, total_checks, console_errors, checks_json, summary, created_at
         FROM verification_run
         WHERE session_id = ?
         ORDER BY id DESC
         LIMIT 5`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;

    const snapshots = db
      .prepare(
        `SELECT label, viewport, width, height, url, image_data_url
         FROM visual_snapshot
         WHERE session_id = ?
         ORDER BY id DESC
         LIMIT 6`,
      )
      .all(sessionId) as Array<Record<string, unknown>>;

    return {
      sessionId: Number(row.id),
      title: String(row.title ?? `Session #${sessionId}`),
      status: String(row.status ?? 'idle'),
      agentRole: String(row.agent_role ?? 'lead'),
      runtimeKind: String(row.runtime_kind ?? 'native'),
      repoName: String(row.repo_name ?? 'repo'),
      branch: String(row.branch ?? 'main'),
      baseBranch: String(row.base_branch ?? 'main'),
      prUrl: row.pr_url ? String(row.pr_url) : null,
      filesChanged: Number(row.files_changed ?? 0),
      insertions: Number(row.insertions ?? 0),
      deletions: Number(row.deletions ?? 0),
      turnsCount: Number(row.turns_count ?? 0),
      tokensUsed: Number(row.tokens_used ?? 0),
      cachedTokens: Number(row.cached_tokens ?? 0),
      estimatedCostUsd: Number(row.estimated_cost_usd ?? 0),
      createdAt: String(row.created_at ?? ''),
      updatedAt: String(row.updated_at ?? ''),
      messages: messages.map((m) => ({
        role: String(m.role ?? 'assistant'),
        content: String(m.content ?? ''),
        modelUsed: m.model_used ? String(m.model_used) : null,
        tokens: Number(m.tokens ?? 0),
        createdAt: m.created_at ? String(m.created_at) : null,
      })),
      planSteps: planSteps.map((p) => ({
        position: Number(p.position ?? 1),
        title: String(p.title ?? ''),
        status: String(p.status ?? 'pending'),
        detail: p.detail ? String(p.detail) : null,
      })),
      verificationRuns: verRuns.map((v) => {
        let checks: ReplayVerificationCheck[] = [];
        try {
          const parsed = JSON.parse(String(v.checks_json ?? '[]')) as unknown;
          if (Array.isArray(parsed)) {
            checks = parsed.map((c: Record<string, unknown>) => ({
              kind: String(c.kind ?? 'check'),
              name: String(c.name ?? ''),
              status: String(c.status ?? 'passed'),
              detail: String(c.detail ?? ''),
            }));
          }
        } catch {
          checks = [];
        }
        return {
          specPath: String(v.spec_path ?? 'SPEC.md'),
          status: String(v.status ?? 'passed'),
          passedChecks: Number(v.passed_checks ?? 0),
          totalChecks: Number(v.total_checks ?? 0),
          consoleErrors: Number(v.console_errors ?? 0),
          summary: String(v.summary ?? ''),
          checks,
          createdAt: v.created_at ? String(v.created_at) : null,
        };
      }),
      snapshots: snapshots.map((s) => ({
        label: String(s.label ?? 'capture'),
        viewport: String(s.viewport ?? 'desktop'),
        width: Number(s.width ?? 1280),
        height: Number(s.height ?? 800),
        url: String(s.url ?? ''),
        imageDataUrl: s.image_data_url ? String(s.image_data_url) : null,
      })),
    };
  } finally {
    db.close();
  }
}
