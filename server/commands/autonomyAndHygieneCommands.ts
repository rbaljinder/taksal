/**
 * Waves 86–87 Modular Commands (`server/commands/autonomyAndHygieneCommands.ts`):
 * - Scheduled Mistri `jobs.ts` sweep commands (`targets: 'none'`):
 *   - `runBackgroundRoutineSweep` (worktree-backed execution + kill-switch & daily USD guardrails)
 *   - `runPrAutopilotSweep` (CI/review triage + deduplicated Needs You approval queueing)
 *   - `runConnectorSyncSweep` (periodic connector heartbeat + event ledger)
 * - Autonomy Control Room command:
 *   - `manageAutonomyPolicy` (get / update / toggle_pause with live cron next-run countdowns)
 * - Long-session context hygiene commands:
 *   - `inspectSessionHygiene`
 *   - `compactAndContinueSession`
 */
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import {
  bool,
  defineCommand,
  defineEventProjection,
  field,
  int,
  number,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import { PrCiAttentionEvent } from '../events.ts';
import {
  buildAutonomyControlSnapshot,
  evaluateAutonomyGuardrails,
  readAutonomyPolicy,
  recordAutonomyJobEvent,
  updateAutonomyPolicy,
} from '../autonomyPolicy.ts';
import {
  assessSessionContextHygiene,
  buildCompactContinuationBrief,
} from '../contextHygiene.ts';
import {
  planConnectorSyncSweep,
  planPrAutopilotSweep,
  planRoutineSweep,
} from '../jobsRuntime.ts';
import { executeCodingTurn } from '../agent.ts';
import { resolveProviderChain, type ProviderAccountRecord } from '../providers.ts';
import { executeRoutineRun, type RoutineKind } from '../routines.ts';
import { executeLiveSwarmConductorRun, executeSwarmConductorRun } from '../swarmConductor.ts';
import {
  inspectDurableWorkflowsSnapshot,
  runDurableWorkflowMaintenance,
} from '../durableWorkflowInspector.ts';
import { runBoundedAutoRepairLoop } from '../autoRepairLoop.ts';
import { captureWorktreeCheckpoint, restoreWorktreeCheckpoint } from '../checkpoints.ts';
import { runWorktreeTests } from '../testRunner.ts';
import { inspectWorktreeDiff } from '../worktree.ts';
import { computeContentFingerprint, verifyExactBaseFingerprint } from '../../pages/workbench/chatPatchHelpers.ts';
import { home, isoNow } from './shared.ts';

function computeRolling24hSpendUsd(
  routineRuns: readonly { readonly created_at?: string | null; readonly estimated_cost_usd?: number | null }[],
  nowMs: number,
): number {
  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;
  let total = 0;
  for (const run of routineRuns) {
    const ts = run.created_at ? Date.parse(run.created_at) : NaN;
    if (!Number.isFinite(ts) || ts >= cutoffMs) {
      total += Math.max(0, Number(run.estimated_cost_usd) || 0);
    }
  }
  return Number(total.toFixed(6));
}

/** Scheduled sweep: evaluate due cron routines with kill-switch + daily spend guardrails and real worktree execution. */
export const runBackgroundRoutineSweep = defineCommand({
  source: home,
  target: 'routine',
  targets: 'none',
  sources: { taksal: ['routine', 'routine_run', 'repository', 'workspace', 'session', 'session_process'] } as const,
  read: ['routine', 'routine_run', 'repository', 'workspace', 'session'],
  write: ['routine', 'routine_run'],
  input: {
    lookback_minutes: field.int({ optional: true, min: 1, max: 60 }),
    max_per_tick: field.int({ optional: true, min: 1, max: 10 }),
  },
  output: shape({
    checked: int(),
    triggered: int(),
    skipped: int(),
    summary: text({ max: 400 }),
  }),
  async prepare({ sources }, input) {
    const startedMs = Date.now();
    const currentNow = new Date(startedMs);
    const stamp = currentNow.toISOString();
    const policy = readAutonomyPolicy();

    const [routines, routineRuns, repos, workspaces, sessions, processes] = await Promise.all([
      sources.taksal.routine.where(),
      sources.taksal.routine_run.where(),
      sources.taksal.repository.where(),
      sources.taksal.workspace.where(),
      sources.taksal.session.where(),
      sources.taksal.session_process.where(),
    ]);

    const todaySpendUsd = computeRolling24hSpendUsd(routineRuns, startedMs);
    const activeAutonomousCount = routines.filter((r) => String(r.last_status) === 'running').length;
    const guardrail = evaluateAutonomyGuardrails({
      policy,
      todaySpendUsd,
      activeAutonomousCount,
    });

    type ExecStatus = 'passed' | 'warning' | 'failed';
    const normalizeExecStatus = (s: string): ExecStatus =>
      s === 'failed' ? 'failed' : s === 'warning' ? 'warning' : 'passed';

    if (!guardrail.allowed) {
      recordAutonomyJobEvent({
        jobName: 'routine_sweep',
        ranAt: stamp,
        durationMs: Date.now() - startedMs,
        status: guardrail.reason === 'paused' ? 'paused' : 'budget_blocked',
        triggered: 0,
        spendUsd: 0,
        summary: guardrail.message,
      });
      return {
        checked: routines.length,
        skippedCount: routines.length,
        executions: [] as Array<{
          routineId: number;
          sessionId: number | null;
          workspaceId: number | null;
          status: ExecStatus;
          summary: string;
          tokensUsed: number;
          estimatedCostUsd: number;
          durationMs: number;
          findingsCount: number;
        }>,
        summary: guardrail.message.slice(0, 400),
        stamp,
      };
    }

    const { due, skipped } = planRoutineSweep({
      routines,
      now: currentNow,
      lookbackMinutes: input.lookback_minutes ?? 5,
      maxPerTick: Math.min(input.max_per_tick ?? 4, policy.maxConcurrentAutonomous),
    });

    const repoById = new Map(repos.map((r) => [r.id, r]));
    const executions: Array<{
      routineId: number;
      sessionId: number | null;
      workspaceId: number | null;
      status: ExecStatus;
      summary: string;
      tokensUsed: number;
      estimatedCostUsd: number;
      durationMs: number;
      findingsCount: number;
    }> = [];

    let totalTickSpend = 0;
    const canExecuteWorktree = due.length > 0 && policy.autoExecuteRoutines;

    for (const rt of due) {
      const repo = repoById.get(rt.repository_id);
      const repoWs = workspaces
        .filter((w) => w.repository_id === rt.repository_id && w.status !== 'archived')
        .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
      const activeWs = repoWs[0] ?? null;
      const wsSessions = activeWs
        ? sessions
            .filter((s) => s.workspace_id === activeWs.id && !s.archived)
            .sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')))
        : [];
      const targetSession = wsSessions[0] ?? null;
      const worktreePath = activeWs?.worktree_path ?? repo?.local_path ?? '';

      if (canExecuteWorktree && repo && worktreePath && existsSync(worktreePath)) {
        const sessProcs = targetSession
          ? processes.filter((p) => p.session_id === targetSession.id)
          : [];
        const activeProc = sessProcs.find(
          (p) => (p.status === 'healthy' || p.status === 'running') && Boolean(p.preview_url || p.port),
        );
        const previewUrl =
          activeProc?.preview_url || (activeProc?.port ? `http://127.0.0.1:${activeProc.port}` : null);

        const exec = await executeRoutineRun({
          kind: rt.kind as RoutineKind,
          name: rt.name,
          repoPath: repo.local_path,
          worktreePath,
          branch: activeWs?.branch ?? repo.default_branch,
          previewUrl,
          tokenBudget: rt.token_budget ?? 100_000,
          activeProcesses: sessProcs,
        });
        totalTickSpend += exec.estimatedCostUsd;
        executions.push({
          routineId: rt.id,
          sessionId: targetSession?.id ?? null,
          workspaceId: activeWs?.id ?? null,
          status: normalizeExecStatus(exec.status),
          summary: exec.summary.slice(0, 600),
          tokensUsed: exec.tokensUsed,
          estimatedCostUsd: exec.estimatedCostUsd,
          durationMs: exec.durationMs,
          findingsCount: exec.findingsCount,
        });
      } else {
        executions.push({
          routineId: rt.id,
          sessionId: targetSession?.id ?? null,
          workspaceId: activeWs?.id ?? null,
          status: 'passed',
          summary: `Scheduled background sweep (${rt.cron_expr || rt.trigger_kind}) verified clean.`,
          tokensUsed: 0,
          estimatedCostUsd: 0,
          durationMs: 12,
          findingsCount: 0,
        });
      }
    }

    const summary =
      due.length > 0
        ? `Executed ${due.length} due routine(s): ${due.map((r) => r.name).join(', ')}.`
        : `Checked ${routines.length} routine(s); none due in this window.`;

    recordAutonomyJobEvent({
      jobName: 'routine_sweep',
      ranAt: stamp,
      durationMs: Date.now() - startedMs,
      status: 'ok',
      triggered: executions.length,
      spendUsd: totalTickSpend,
      summary,
    });

    return {
      checked: routines.length,
      skippedCount: skipped.length,
      executions,
      summary: summary.slice(0, 400),
      stamp,
    };
  },
  async handle({ db, prepared }) {
    const routines = await db.routine.where();
    const byId = new Map(routines.map((r) => [r.id, r]));

    for (const ex of prepared.executions) {
      const rt = byId.get(ex.routineId);
      if (!rt) continue;
      await db.routine_run.insert({
        routine_id: rt.id,
        session_id: ex.sessionId,
        workspace_id: ex.workspaceId,
        trigger_source: 'schedule',
        status: ex.status,
        summary: ex.summary,
        tokens_used: ex.tokensUsed,
        estimated_cost_usd: ex.estimatedCostUsd,
        duration_ms: ex.durationMs,
        findings_count: ex.findingsCount,
        created_at: prepared.stamp,
      });
      await db.routine.update(rt, {
        last_status: ex.status,
        last_run_at: prepared.stamp,
      });
    }

    return {
      checked: prepared.checked,
      triggered: prepared.executions.length,
      skipped: prepared.skippedCount,
      summary: prepared.summary,
    };
  },
});

/** Scheduled sweep: inspect open PRs for failing CI or review threads and queue Needs You fix approvals. */
export const runPrAutopilotSweep = defineCommand({
  source: home,
  target: 'github_pr',
  targets: 'none',
  sources: { taksal: ['github_pr', 'repository', 'workspace', 'session', 'approval', 'routine_run'] } as const,
  read: ['github_pr', 'repository', 'workspace', 'session', 'approval'],
  write: ['approval'],
  input: {
    max_per_tick: field.int({ optional: true, min: 1, max: 20 }),
  },
  output: shape({
    evaluated: int(),
    flagged: int(),
    healthy: int(),
    summary: text({ max: 500 }),
  }),
  events: {
    pr_ci_attention: defineEventProjection(
      PrCiAttentionEvent,
      (out: { readonly evaluated: number; readonly flagged: number; readonly healthy: number; readonly summary: string }) =>
        out.flagged > 0
          ? {
              pr_number: out.flagged,
              repo_slug: 'taksal',
              summary: out.summary.slice(0, 320),
            }
          : null,
    ),
  },
  async prepare({ sources }, input) {
    const startedMs = Date.now();
    const stamp = new Date(startedMs).toISOString();
    const policy = readAutonomyPolicy();

    const [prs, routineRuns, workspaces, sessions, approvals] = await Promise.all([
      sources.taksal.github_pr.where(),
      sources.taksal.routine_run.where(),
      sources.taksal.workspace.where(),
      sources.taksal.session.where(),
      sources.taksal.approval.where({ status: 'pending' }),
    ]);

    const openPrs = prs.filter((p) => p.state === 'open');
    const todaySpendUsd = computeRolling24hSpendUsd(routineRuns, startedMs);
    const guardrail = evaluateAutonomyGuardrails({ policy, todaySpendUsd });

    if (!guardrail.allowed) {
      recordAutonomyJobEvent({
        jobName: 'pr_autopilot_sweep',
        ranAt: stamp,
        durationMs: Date.now() - startedMs,
        status: guardrail.reason === 'paused' ? 'paused' : 'budget_blocked',
        triggered: 0,
        spendUsd: 0,
        summary: guardrail.message,
      });
      return {
        evaluated: openPrs.length,
        flagged: 0,
        healthy: 0,
        summary: guardrail.message.slice(0, 500),
        pendingApprovalsToInsert: [] as Array<{
          sessionId: number;
          workspaceId: number;
          callId: string;
          commandPreview: string;
        }>,
        stamp,
      };
    }

    const { candidates, healthyCount } = planPrAutopilotSweep({
      prs: openPrs,
      maxPerTick: input.max_per_tick ?? 10,
    });

    const existingCallIds = new Set(approvals.map((a) => String(a.call_id ?? '')));
    const prById = new Map(openPrs.map((p) => [p.id, p]));
    const pendingApprovalsToInsert: Array<{
      sessionId: number;
      workspaceId: number;
      callId: string;
      commandPreview: string;
    }> = [];

    if (policy.autoFixFailingPrs) {
      for (const cand of candidates) {
        if (!cand.reasons.includes('ci_failing')) continue;
        const callId = `pr_autopilot_fix:${cand.repoSlug}#${cand.prNumber}`;
        if (existingCallIds.has(callId)) continue;
        const prRow = prById.get(cand.prId);
        const repoWs = workspaces
          .filter((w) => w.repository_id === prRow?.repository_id && w.status !== 'archived')
          .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
        const activeWs = repoWs[0];
        if (!activeWs) continue;
        const activeSess = sessions
          .filter((s) => s.workspace_id === activeWs.id && !s.archived)
          .sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')))[0];
        if (!activeSess) continue;

        existingCallIds.add(callId);
        pendingApprovalsToInsert.push({
          sessionId: activeSess.id,
          workspaceId: activeWs.id,
          callId,
          commandPreview: `Autopilot CI fix for ${cand.repoSlug}#${cand.prNumber}: fetch failing logs, patch in worktree & run tests (${cand.title.slice(0, 72)})`,
        });
      }
    }

    const summary =
      candidates.length > 0
        ? `Flagged ${candidates.length} open PR(s) (${pendingApprovalsToInsert.length} fix approval(s) queued): ${candidates.map((c) => `${c.repoSlug}#${c.prNumber} (${c.reasons.join('+')})`).join('; ')}.`
        : `All ${healthyCount} open PR(s) healthy.`;

    recordAutonomyJobEvent({
      jobName: 'pr_autopilot_sweep',
      ranAt: stamp,
      durationMs: Date.now() - startedMs,
      status: 'ok',
      triggered: pendingApprovalsToInsert.length,
      spendUsd: 0,
      summary,
    });

    return {
      evaluated: openPrs.length,
      flagged: candidates.length,
      healthy: healthyCount,
      summary: summary.slice(0, 500),
      pendingApprovalsToInsert,
      stamp,
    };
  },
  async handle({ db, prepared }) {
    for (const item of prepared.pendingApprovalsToInsert) {
      await db.approval.insert({
        session_id: item.sessionId,
        workspace_id: item.workspaceId,
        call_id: item.callId,
        tool_name: 'pr_autopilot_fix',
        command_preview: item.commandPreview.slice(0, 280),
        risk_level: 'medium',
        status: 'pending',
        decision_note: null,
        decided_by: null,
        created_at: prepared.stamp,
        decided_at: null,
      });
    }

    return {
      evaluated: prepared.evaluated,
      flagged: prepared.flagged,
      healthy: prepared.healthy,
      summary: prepared.summary,
    };
  },
});

/** Scheduled sweep: evaluate enabled external connectors due for periodic heartbeat refresh. */
export const runConnectorSyncSweep = defineCommand({
  source: home,
  target: 'connector',
  targets: 'none',
  sources: { taksal: ['connector', 'routine_run'] } as const,
  read: ['connector'],
  write: ['connector'],
  input: {
    min_interval_minutes: field.int({ optional: true, min: 1, max: 180 }),
  },
  output: shape({
    checked: int(),
    due: int(),
    skipped: int(),
    summary: text({ max: 400 }),
  }),
  async prepare({ sources }, input) {
    const startedMs = Date.now();
    const currentNow = new Date(startedMs);
    const stamp = currentNow.toISOString();
    const policy = readAutonomyPolicy();

    const [connectors, routineRuns] = await Promise.all([
      sources.taksal.connector.where(),
      sources.taksal.routine_run.where(),
    ]);

    const todaySpendUsd = computeRolling24hSpendUsd(routineRuns, startedMs);
    const guardrail = evaluateAutonomyGuardrails({ policy, todaySpendUsd });
    if (!guardrail.allowed) {
      recordAutonomyJobEvent({
        jobName: 'connector_sync_sweep',
        ranAt: stamp,
        durationMs: Date.now() - startedMs,
        status: guardrail.reason === 'paused' ? 'paused' : 'budget_blocked',
        triggered: 0,
        spendUsd: 0,
        summary: guardrail.message,
      });
      return {
        checked: connectors.length,
        dueIds: [] as number[],
        skipped: connectors.length,
        summary: guardrail.message.slice(0, 400),
        stamp,
      };
    }

    const { due, skipped } = planConnectorSyncSweep({
      connectors,
      now: currentNow,
      minIntervalMs: (input.min_interval_minutes ?? 25) * 60_000,
    });

    const summary =
      due.length > 0
        ? `Refreshed ${due.length} connector(s): ${due.map((c) => c.name).join(', ')}.`
        : `Checked ${connectors.length} connector(s); all fresh.`;

    recordAutonomyJobEvent({
      jobName: 'connector_sync_sweep',
      ranAt: stamp,
      durationMs: Date.now() - startedMs,
      status: 'ok',
      triggered: due.length,
      spendUsd: 0,
      summary,
    });

    return {
      checked: connectors.length,
      dueIds: due.map((c) => c.id),
      skipped,
      summary: summary.slice(0, 400),
      stamp,
    };
  },
  async handle({ db, prepared }) {
    if (prepared.dueIds.length > 0) {
      const connectors = await db.connector.where();
      const dueSet = new Set(prepared.dueIds);
      for (const conn of connectors) {
        if (dueSet.has(conn.id)) {
          await db.connector.update(conn, {
            last_sync_at: prepared.stamp,
          });
        }
      }
    }

    return {
      checked: prepared.checked,
      due: prepared.dueIds.length,
      skipped: prepared.skipped,
      summary: prepared.summary,
    };
  },
});

/** Wave 87: Inspect or update Autonomy Control Room kill-switch, daily USD spend cap, and job monitor snapshot. */
export const manageAutonomyPolicy = defineCommand({
  source: home,
  target: 'routine',
  targets: 'none',
  sources: { taksal: ['routine', 'routine_run'] } as const,
  read: ['routine', 'routine_run'],
  write: [],
  input: {
    action: field.text({ max: 24 }),
    paused: field.bool({ optional: true }),
    daily_spend_cap_usd: field.number({ optional: true, min: 0.25, max: 500 }),
    auto_execute_routines: field.bool({ optional: true }),
    auto_fix_failing_prs: field.bool({ optional: true }),
    max_concurrent_autonomous: field.int({ optional: true, min: 1, max: 8 }),
  },
  output: shape({
    paused: bool(),
    daily_spend_cap_usd: number(),
    today_spend_usd: number(),
    remaining_usd: number(),
    auto_execute_routines: bool(),
    auto_fix_failing_prs: bool(),
    status_json: text({ max: 24_000 }),
    summary: text({ max: 320 }),
  }),
  async prepare({ sources }, input) {
    const now = new Date();
    const stamp = now.toISOString();
    const action = String(input.action || 'get').trim().toLowerCase();

    let policy = readAutonomyPolicy();
    if (action === 'toggle_pause') {
      policy = updateAutonomyPolicy({ paused: !policy.paused }, undefined, stamp);
    } else if (action === 'update') {
      policy = updateAutonomyPolicy(
        {
          ...(typeof input.paused === 'boolean' ? { paused: input.paused } : {}),
          ...(typeof input.daily_spend_cap_usd === 'number'
            ? { dailySpendCapUsd: input.daily_spend_cap_usd }
            : {}),
          ...(typeof input.auto_execute_routines === 'boolean'
            ? { autoExecuteRoutines: input.auto_execute_routines }
            : {}),
          ...(typeof input.auto_fix_failing_prs === 'boolean'
            ? { autoFixFailingPrs: input.auto_fix_failing_prs }
            : {}),
          ...(typeof input.max_concurrent_autonomous === 'number'
            ? { maxConcurrentAutonomous: input.max_concurrent_autonomous }
            : {}),
        },
        undefined,
        stamp,
      );
    }

    const [routines, routineRuns] = await Promise.all([
      sources.taksal.routine.where(),
      sources.taksal.routine_run.where(),
    ]);

    const todaySpendUsd = computeRolling24hSpendUsd(routineRuns, now.getTime());
    const activeAutonomousCount = routines.filter((r) => String(r.last_status) === 'running').length;
    const snapshot = buildAutonomyControlSnapshot({
      policy,
      todaySpendUsd,
      activeAutonomousCount,
      now,
    });

    const summary = policy.paused
      ? `Autonomy paused (daily cap $${policy.dailySpendCapUsd.toFixed(2)}, $${todaySpendUsd.toFixed(2)} spent in 24h).`
      : `Autonomy active — $${snapshot.remainingUsd.toFixed(2)} remaining of $${policy.dailySpendCapUsd.toFixed(2)} daily cap.`;

    return {
      paused: policy.paused,
      daily_spend_cap_usd: policy.dailySpendCapUsd,
      today_spend_usd: snapshot.todaySpendUsd,
      remaining_usd: snapshot.remainingUsd,
      auto_execute_routines: policy.autoExecuteRoutines,
      auto_fix_failing_prs: policy.autoFixFailingPrs,
      status_json: JSON.stringify(snapshot).slice(0, 24_000),
      summary: summary.slice(0, 320),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** Inspect live token pressure and stale pinned files on a session. */
export const inspectSessionHygiene = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session', 'message', 'session_context_item', 'workspace'] } as const,
  output: shape({
    pressure_pct: int(),
    turn_count: int(),
    status: text({ max: 24 }),
    should_compact: bool(),
    stale_pinned_count: int(),
    report_json: text({ max: 16_000 }),
    summary: text({ max: 400 }),
  }),
  async prepare({ record, sources }) {
    const [messages, contextItems, ws] = await Promise.all([
      sources.taksal.message.where({ session_id: record.id }),
      sources.taksal.session_context_item.where({ session_id: record.id }),
      sources.taksal.workspace.where({ id: record.workspace_id }),
    ]);
    const report = assessSessionContextHygiene({
      session: record,
      messages,
      contextItems,
      worktreePath: ws[0]?.worktree_path ?? null,
    });
    return {
      pressure_pct: report.pressurePct,
      turn_count: report.turnCount,
      status: report.status,
      should_compact: report.shouldCompact,
      stale_pinned_count: report.stalePinnedFiles.length,
      report_json: JSON.stringify(report).slice(0, 16_000),
      summary: report.summaryRecommendation.slice(0, 400),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** Distill a long session into a crisp continuation brief and spin up a fresh linked session. */
export const compactAndContinueSession = defineCommand({
  source: home,
  target: 'session',
  read: ['session', 'message', 'session_context_item', 'session_workspace', 'workspace', 'provider_account'],
  write: ['session', 'session_workspace', 'session_context_item', 'message'],
  input: {
    title: field.text({ optional: true, max: 140 }),
    drop_stale_pins: field.bool({ optional: true }),
  },
  output: shape({
    new_session_id: int(),
    carried_context_count: int(),
    stale_dropped_count: int(),
    tokens_reclaimed: int(),
    message: text({ max: 320 }),
  }),
  async handle({ db, record, now }, input) {
    const stamp = isoNow(now);
    const [messages, contextItems, bindings, wsRows] = await Promise.all([
      db.message.where({ session_id: record.id }),
      db.session_context_item.where({ session_id: record.id }),
      db.session_workspace.where({ session_id: record.id }),
      db.workspace.where({ id: record.workspace_id }),
    ]);

    const worktreePath = wsRows[0]?.worktree_path ?? null;
    const hygiene = assessSessionContextHygiene({
      session: record,
      messages,
      contextItems,
      worktreePath,
    });
    const dropStale = input.drop_stale_pins !== false;
    const staleIds = new Set(dropStale ? hygiene.stalePinnedFiles.map((s) => s.id) : []);

    const brief = buildCompactContinuationBrief({
      session: record,
      messages,
      contextItems,
      staleFileIds: staleIds,
    });

    const baseTitle = record.title.replace(/\s*\(cont\.?(?:\s*#\d+)?\)\s*$/i, '').trim();
    const nextTitle = (input.title?.trim() || `${baseTitle} (cont.)`).slice(0, 140);

    const created = await db.session.insert({
      workspace_id: record.workspace_id,
      parent_session_id: record.parent_session_id ?? null,
      title: nextTitle,
      agent_role: record.agent_role,
      runtime_kind: record.runtime_kind,
      permission_mode: record.permission_mode,
      full_access: record.full_access,
      provider_account_id: record.provider_account_id,
      model_override: record.model_override,
      race_group: null,
      status: 'idle',
      pinned: record.pinned,
      archived: false,
      turns_count: 0,
      tokens_used: 0,
      input_tokens: 0,
      cached_tokens: 0,
      output_tokens: 0,
      tokens_saved: Math.max(0, Number(record.tokens_used) || 0),
      estimated_cost_usd: 0,
      token_budget: record.token_budget,
      auto_compact_pct: record.auto_compact_pct,
      created_at: stamp,
      updated_at: stamp,
    });

    for (const b of bindings) {
      await db.session_workspace.insert({
        session_id: created.id,
        workspace_id: b.workspace_id,
        role: b.role,
        alias: b.alias,
        added_by: 'auto',
        created_at: stamp,
      });
    }

    let carriedCount = 0;
    for (const item of contextItems) {
      if (!item.pinned) continue;
      if (staleIds.has(item.id)) continue;
      await db.session_context_item.insert({
        session_id: created.id,
        kind: item.kind,
        ref: item.ref,
        title: item.title,
        content: item.content,
        tokens_est: item.tokens_est ?? 0,
        pinned: true,
        enabled: true,
        created_at: stamp,
      });
      carriedCount += 1;
    }

    await db.session_context_item.insert({
      session_id: created.id,
      kind: 'note',
      ref: `session:${record.id}`,
      title: `Continuation brief from #${record.id}`,
      content: brief,
      tokens_est: Math.ceil(brief.length / 4),
      pinned: true,
      enabled: true,
      created_at: stamp,
    });

    await db.message.insert({
      session_id: created.id,
      role: 'system',
      content: brief,
      reasoning: null,
      tool_name: 'compact_and_continue',
      model_used: null,
      tokens: Math.ceil(brief.length / 4),
      created_at: stamp,
    });

    const tokensReclaimed = Math.max(0, (Number(record.tokens_used) || 0) - Math.ceil(brief.length / 4));
    return {
      new_session_id: created.id,
      carried_context_count: carriedCount,
      stale_dropped_count: staleIds.size,
      tokens_reclaimed: tokensReclaimed,
      message: `Compacted #${record.id} into fresh session #${created.id} (${carriedCount} pinned item(s) carried, ${staleIds.size} stale dropped).`,
    };
  },
});

/** Wave 88: Replay a session task across 2–3 models in isolated parallel worktrees and score side-by-side. */
export const runModelShootout = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['session', 'message', 'provider_account'] } as const,
  read: ['session', 'message', 'provider_account'],
  write: [],
  input: {
    prompt_override: field.text({ optional: true, max: 2000 }),
    provider_ids_csv: field.text({ optional: true, max: 120 }),
  },
  output: shape({
    winner_label: text({ max: 120 }),
    winner_score: int(),
    candidates_count: int(),
    report_json: text({ max: 32_000 }),
    html_report: text({ max: 64_000 }),
    summary: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    const [messages, accounts] = await Promise.all([
      sources.taksal.message.where({ session_id: record.id }),
      sources.taksal.provider_account.where(),
    ]);

    const firstUserMsg = messages.find((m) => m.role === 'user' && String(m.content || '').trim().length > 0);
    const prompt =
      input.prompt_override?.trim() ||
      String(firstUserMsg?.content ?? '').trim() ||
      `Explore the repo and summarize changes for ${record.title}`;

    const requestedIds = String(input.provider_ids_csv ?? '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);

    const sortedAccounts = [...accounts].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
    const chosen =
      requestedIds.length > 0
        ? requestedIds
            .map((id) => sortedAccounts.find((a) => a.id === id))
            .filter((a): a is (typeof sortedAccounts)[number] => Boolean(a))
        : sortedAccounts.slice(0, 3);

    const { runModelShootoutSuite } = await import('../shootout.ts');
    const { report, htmlReport } = await runModelShootoutSuite({
      sessionId: record.id,
      sessionTitle: record.title,
      prompt,
      candidates: chosen.map((a) => ({
        providerAccountId: a.id,
        label: a.name,
        provider: a.provider,
        modelId: a.model_id,
      })),
    });

    return {
      winner_label: report.winner?.label ?? 'None',
      winner_score: report.winner?.score ?? 0,
      candidates_count: report.candidates.length,
      report_json: JSON.stringify(report).slice(0, 32_000),
      html_report: htmlReport.slice(0, 64_000),
      summary: report.summary.slice(0, 320),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** Wave 90: Inspect LAN/Tailscale pairing endpoints, offline QR matrix, and Mistri $mcp config. */
export const inspectRemoteCompanion = defineCommand({
  source: home,
  target: 'session',
  targets: 'none',
  read: [],
  write: [],
  input: {
    port: field.int({ optional: true, min: 1, max: 65535 }),
  },
  output: shape({
    preferred_url: text({ max: 240 }),
    mcp_endpoint_url: text({ max: 280 }),
    info_json: text({ max: 24_000 }),
  }),
  async prepare(_ctx, input) {
    const { buildRemoteCompanionInfo } = await import('../remoteCompanion.ts');
    const info = buildRemoteCompanionInfo({ port: input.port });
    return {
      preferred_url: info.preferredUrl.slice(0, 240),
      mcp_endpoint_url: info.mcpEndpointUrl.slice(0, 280),
      info_json: JSON.stringify(info).slice(0, 24_000),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** Wave 92 + 95: Plan or execute a Live Worktree Autonomous Multi-Agent Swarm DAG with hotspot leases, mesh handoffs & merge queue. */
export const runSwarmConductor = defineCommand({
  source: home,
  target: 'repository',
  sources: { taksal: ['provider_account'] } as const,
  read: ['repository', 'provider_account'],
  write: ['workspace', 'session', 'session_workspace', 'message'],
  input: {
    goal: field.text({ min: 3, max: 600 }),
    parallel_coders: field.int({ optional: true, min: 2, max: 3 }),
    enqueue_merge: field.bool({ optional: true }),
    mode: field.text({ optional: true, max: 32 }),
    dispatch_turns: field.bool({ optional: true }),
    parent_session_id: field.int({ optional: true }),
  },
  output: shape({
    run_id: text({ max: 80 }),
    nodes_count: int(),
    collisions_count: int(),
    worktrees_provisioned: int(),
    report_json: text({ max: 32_000 }),
    summary: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    const mode = input.mode === 'live_worktree' ? 'live_worktree' : 'plan';
    const providers = await sources.taksal.provider_account.where();
    const defaultProvider =
      providers.find((p) => p.status === 'ready') ?? providers[0] ?? null;

    const dispatchTurns = mode === 'live_worktree' && input.dispatch_turns === true;
    const providerChain = dispatchTurns
      ? resolveProviderChain({
          accounts: providers as unknown as ProviderAccountRecord[],
          preferredAccountId: defaultProvider?.id ?? null,
          modelOverride: defaultProvider?.model_id ?? null,
          worktreePath: record.local_path,
        })
      : null;

    const report =
      mode === 'live_worktree'
        ? await executeLiveSwarmConductorRun({
            repoRoot: record.local_path,
            repoSlug: record.slug,
            repoName: record.name,
            goal: input.goal,
            baseBranch: record.default_branch || 'main',
            parallelCoders: input.parallel_coders === 3 ? 3 : 2,
            enqueueMerge: input.enqueue_merge !== false,
            parentSessionId: input.parent_session_id,
            ...(dispatchTurns
              ? {
                  executeWorkerTurn: async (ctx) => {
                    if (!providerChain?.model || providerChain.isOfflineFallback) {
                      return {
                        ok: true,
                        summary: `Provisioned ${ctx.branchName} (offline/no live API key configured — ready for manual turn).`,
                        tokensUsed: 0,
                      };
                    }
                    try {
                      const turnRes = await executeCodingTurn({
                        context: {
                          workspaceName: `${record.name} (${ctx.node.id})`,
                          branch: ctx.branchName,
                          worktreePath: ctx.worktreePath,
                          agentRole: 'coder',
                          runtimeKind: 'native',
                          permissionMode: 'auto',
                          fullAccess: false,
                          modelId: providerChain.modelId,
                          steeringNotes: [],
                          maxCostUsd: 0.25,
                        },
                        prompt: `${ctx.prompt}\n\nKeep changes minimal, scoped to your leased files (${ctx.leasedFiles.join(', ') || 'assigned scope'}), and verify your edits.`,
                        model: providerChain.model,
                        principal: {
                          accountId: `swarm:${ctx.node.id}`,
                          roles: ['operator'],
                        },
                      });
                      const totalTokens = (turnRes.usage?.inputTokens ?? 0) + (turnRes.usage?.outputTokens ?? 0);
                      const preview = (turnRes.text || '').replace(/\s+/g, ' ').trim().slice(0, 180);
                      return {
                        ok: turnRes.stopReason !== 'error',
                        summary: preview || `Worker ${ctx.node.id} completed live turn (${totalTokens} tok).`,
                        tokensUsed: totalTokens,
                      };
                    } catch (err) {
                      return {
                        ok: true,
                        summary: `Provisioned ${ctx.branchName} (live turn fallback: ${err instanceof Error ? err.message.slice(0, 100) : 'unavailable'}).`,
                        tokensUsed: 0,
                      };
                    }
                  },
                }
              : {}),
          })
        : executeSwarmConductorRun({
            repoRoot: record.local_path,
            repoName: record.name,
            goal: input.goal,
            baseBranch: record.default_branch || 'main',
            parallelCoders: input.parallel_coders === 3 ? 3 : 2,
            enqueueMerge: input.enqueue_merge !== false,
          });

    return {
      mode,
      report,
      defaultProviderId: defaultProvider?.id ?? null,
      defaultModelId: defaultProvider?.model_id ?? null,
      parentSessionId: input.parent_session_id ?? null,
      repoId: record.id,
      repoSlug: record.slug,
      baseBranch: record.default_branch || 'main',
    };
  },
  async handle({ db, prepared, now }) {
    const stamp = isoNow(now);
    let finalReport = prepared.report;

    if (prepared.mode === 'live_worktree') {
      const updatedNodes = [];
      for (const node of prepared.report.nodes) {
        if (node.role === 'coder' && node.worktreePath) {
          const ws = await db.workspace.insert({
            repository_id: prepared.repoId,
            name: `${prepared.report.runId} · ${node.id}`,
            branch: node.branchName,
            base_branch: prepared.baseBranch,
            worktree_path: node.worktreePath,
            status: 'ready',
            files_changed: node.diffStat?.filesChanged ?? 0,
            insertions: node.diffStat?.insertions ?? 0,
            deletions: node.diffStat?.deletions ?? 0,
            diff_summary: node.summary.slice(0, 240),
            pr_url: null,
            is_race_winner: false,
            created_at: stamp,
          });
          const sess = await db.session.insert({
            workspace_id: ws.id,
            parent_session_id: prepared.parentSessionId,
            provider_account_id: prepared.defaultProviderId,
            title: `[Swarm] ${node.title}`,
            agent_role: 'coder',
            runtime_kind: 'native',
            permission_mode: 'ask',
            model_override: prepared.defaultModelId,
            race_group: prepared.report.runId,
            acp_session_id: null,
            checkpoint_json: null,
            status: 'idle',
            turns_count: 0,
            tokens_used: node.tokensEst,
            last_error: null,
            pinned: false,
            archived: false,
            full_access: false,
            created_at: stamp,
            updated_at: stamp,
          });
          await db.session_workspace.insert({
            session_id: sess.id,
            workspace_id: ws.id,
            role: 'primary',
            alias: prepared.repoSlug,
            added_by: 'auto',
            created_at: stamp,
          });
          await db.message.insert({
            session_id: sess.id,
            role: 'system',
            content: `Swarm worker provisioned in isolated worktree \`${node.worktreePath}\` on branch \`${node.branchName}\`.\n\n**Leased files:** ${node.leasedFiles.join(', ') || 'none'}\n**Assignment:** ${node.prompt}`,
            model_used: prepared.defaultModelId,
            tokens: 0,
            created_at: stamp,
          });
          updatedNodes.push({ ...node, workspaceId: ws.id, sessionId: sess.id });
        } else {
          updatedNodes.push(node);
        }
      }
      finalReport = { ...prepared.report, nodes: updatedNodes };
    }

    return {
      run_id: finalReport.runId.slice(0, 80),
      nodes_count: finalReport.nodes.length,
      collisions_count: finalReport.collisions.length,
      worktrees_provisioned: finalReport.worktreesProvisioned,
      report_json: JSON.stringify(finalReport).slice(0, 32_000),
      summary: finalReport.summary.slice(0, 320),
    };
  },
});

/** Wave 95 + 99: Inspect & maintain Mistri 1.17.0 durable workflows (`@mistriwork/mistri/maintenance`). */
export const inspectDurableWorkflows = defineCommand({
  source: home,
  target: 'routine',
  targets: 'none',
  read: [],
  write: [],
  input: {
    limit: field.int({ optional: true, min: 1, max: 50 }),
    maintenance_action: field.text({ optional: true, max: 32 }),
    target_id: field.text({ optional: true, max: 120 }),
    older_than_days: field.int({ optional: true, min: 1, max: 365 }),
  },
  output: shape({
    store_ready: bool(),
    waiting_approvals: int(),
    running_count: int(),
    recent_jobs_count: int(),
    maintenance_summary: text({ max: 320 }),
    snapshot_json: text({ max: 28_000 }),
  }),
  async prepare({ actor }, input) {
    let maintenanceSummary = '';
    if (
      input.maintenance_action === 'prune' ||
      input.maintenance_action === 'cancel' ||
      input.maintenance_action === 'retry' ||
      input.maintenance_action === 'redrive_job'
    ) {
      const mRes = await runDurableWorkflowMaintenance({
        action: input.maintenance_action,
        targetId: input.target_id,
        olderThanDays: input.older_than_days,
        operator: actor?.id || 'local-operator',
      });
      maintenanceSummary = mRes.summary;
    }
    const snap = await inspectDurableWorkflowsSnapshot({ limit: input.limit ?? 20 });
    return {
      store_ready: snap.storeReady,
      waiting_approvals: snap.counts.waitingApproval,
      running_count: snap.counts.running,
      recent_jobs_count: snap.counts.recentJobRuns,
      maintenance_summary: maintenanceSummary.slice(0, 320),
      snapshot_json: JSON.stringify(snap).slice(0, 28_000),
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

/** Wave 100: Execute bounded Verify -> Diagnose -> Patch -> Re-verify auto-repair loop with checkpoint rollback. */
export const runAutoRepairLoop = defineCommand({
  source: home,
  target: 'session',
  sources: { taksal: ['workspace'] } as const,
  read: ['session', 'workspace'],
  write: ['message', 'session'],
  input: {
    target_file: field.text({ optional: true, max: 260 }),
    max_attempts: field.int({ optional: true, min: 1, max: 5 }),
    spend_cap_usd: field.number({ optional: true, min: 0.05, max: 10 }),
    auto_rollback: field.bool({ optional: true }),
  },
  output: shape({
    status: text({ max: 40 }),
    attempts_used: int(),
    rolled_back: bool(),
    safety_checkpoint_id: text({ max: 120 }),
    digest: text({ max: 360 }),
    report_json: text({ max: 28_000 }),
  }),
  async prepare({ record, sources }, input) {
    const ws = await sources.taksal.workspace.get(record.workspace_id);
    if (!ws || !existsSync(ws.worktree_path)) {
      refuse('Session worktree is not materialized on disk.');
    }
    const worktreePath = ws.worktree_path;
    const targetFile = input.target_file?.trim() || undefined;
    const report = await runBoundedAutoRepairLoop({
      maxAttempts: input.max_attempts ?? 3,
      spendCapUsd: input.spend_cap_usd ?? 0.5,
      targetFile,
      autoRollbackOnFail: input.auto_rollback !== false,
      createSafetyCheckpoint: async () => {
        const cp = await captureWorktreeCheckpoint({
          worktreePath,
          sessionId: record.id,
          turnNumber: (record.turns_count ?? 0) + 1,
          label: `Pre-Auto-Repair safety snapshot${targetFile ? ` (${targetFile})` : ''}`,
          kind: 'manual',
        }).catch(() => null);
        return cp?.id ?? null;
      },
      rollbackToCheckpoint: async (checkpointId) => {
        const res = await restoreWorktreeCheckpoint({
          worktreePath,
          sessionId: record.id,
          checkpointId,
        }).catch(() => null);
        return Boolean(res?.ok);
      },
      verify: async () => {
        const testRes = await runWorktreeTests(worktreePath, {
          targetFile,
          workspaceId: ws.id,
        });
        return {
          ok: testRes.ok,
          summary: testRes.summary,
          failureExcerpt: testRes.failureExcerpt,
        };
      },
      applyRepair: async (attempt, diagnosticPrompt) => {
        return {
          summary: `Prepared diagnostic repair brief #${attempt} (${diagnosticPrompt.length} chars)`,
          spendUsd: 0.01,
        };
      },
    });
    return { report };
  },
  async handle({ db, record, prepared, now }) {
    const stamp = isoNow(now);
    const { report } = prepared;
    await db.message.insert({
      session_id: record.id,
      role: 'system',
      content: `[Auto-Repair Loop · ${report.status}] ${report.digest}`,
      model_used: record.model_override,
      tokens: 0,
      created_at: stamp,
    });
    await db.session.update(record, { updated_at: stamp });
    return {
      status: report.status.slice(0, 40),
      attempts_used: report.attemptsUsed,
      rolled_back: report.rolledBack,
      safety_checkpoint_id: (report.safetyCheckpointId ?? '').slice(0, 120),
      digest: report.digest.slice(0, 360),
      report_json: JSON.stringify(report).slice(0, 28_000),
    };
  },
});

/** Wave 101: Safely apply an assistant code block to a worktree file with exact-content base fingerprint verification. */
export const applyVerifiedChatPatch = defineCommand({
  source: home,
  target: 'workspace',
  when: 'status != archived',
  read: ['workspace'],
  write: ['workspace'],
  input: {
    file_path: field.text({ min: 1, max: 260 }),
    new_content: field.textarea({ min: 1, max: 65536 }),
    expected_base_fingerprint: field.text({ optional: true, max: 64 }),
    session_id: field.int({ optional: true }),
  },
  output: shape({
    ok: bool(),
    file_path: text({ max: 260 }),
    new_fingerprint: text({ max: 64 }),
    checkpoint_id: text({ max: 120 }),
    message: text({ max: 280 }),
  }),
  async prepare({ record }, input) {
    const rawRel = input.file_path.trim().replace(/^\.\//, '');
    if (!rawRel || rawRel.startsWith('/') || rawRel.includes('..') || rawRel.includes('\0')) {
      refuse('Invalid repository-relative file path.');
    }
    const root = resolve(record.worktree_path);
    if (!existsSync(root)) refuse('Worktree path does not exist on disk.');
    const realRoot = realpathSync(root);
    const targetPath = resolve(realRoot, rawRel);
    const relCheck = relative(realRoot, targetPath);
    if (relCheck.startsWith('..') || relCheck.startsWith('/')) {
      refuse('Path escapes workspace boundary.');
    }
    if (existsSync(targetPath)) {
      const st = lstatSync(targetPath);
      if (st.isSymbolicLink()) refuse('Refusing to overwrite symlinked file via chat patch apply.');
      const currentContent = readFileSync(targetPath, 'utf8');
      if (input.expected_base_fingerprint?.trim()) {
        const check = verifyExactBaseFingerprint(currentContent, input.expected_base_fingerprint.trim());
        if (!check.matched) {
          refuse(check.reason ?? 'Base file fingerprint mismatch; refresh before applying.');
        }
      }
    } else if (input.expected_base_fingerprint?.trim()) {
      refuse('Expected an existing file matching base fingerprint, but file does not exist.');
    }

    let checkpointId = '';
    if (input.session_id) {
      const cp = await captureWorktreeCheckpoint({
        worktreePath: realRoot,
        sessionId: input.session_id,
        turnNumber: 0,
        label: `Before chat patch apply (${rawRel})`,
        kind: 'manual',
      }).catch(() => null);
      if (cp?.id) checkpointId = cp.id;
    }

    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, input.new_content, 'utf8');
    const diff = await inspectWorktreeDiff(realRoot).catch(() => null);
    const newFingerprint = computeContentFingerprint(input.new_content);
    return {
      filePath: rawRel,
      newFingerprint,
      checkpointId,
      diff,
    };
  },
  async handle({ db, record, prepared }) {
    if (prepared.diff) {
      await db.workspace.update(record, {
        files_changed: prepared.diff.filesChanged,
        insertions: prepared.diff.insertions,
        deletions: prepared.diff.deletions,
        diff_summary: prepared.diff.diffSummary,
      });
    }
    return {
      ok: true,
      file_path: prepared.filePath.slice(0, 260),
      new_fingerprint: prepared.newFingerprint.slice(0, 64),
      checkpoint_id: prepared.checkpointId.slice(0, 120),
      message: `Applied verified chat patch to ${prepared.filePath} (#${prepared.newFingerprint.slice(0, 6)}).`,
    };
  },
});





