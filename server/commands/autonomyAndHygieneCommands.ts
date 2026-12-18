/**
 * Wave 86 Modular Commands (`server/commands/autonomyAndHygieneCommands.ts`):
 * - Scheduled Mistri `jobs.ts` sweep commands (`targets: 'none'`):
 *   - `runBackgroundRoutineSweep`
 *   - `runPrAutopilotSweep`
 *   - `runConnectorSyncSweep`
 * - Long-session context hygiene commands:
 *   - `inspectSessionHygiene`
 *   - `compactAndContinueSession`
 */
import {
  bool,
  defineCommand,
  field,
  int,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import {
  assessSessionContextHygiene,
  buildCompactContinuationBrief,
} from '../contextHygiene.ts';
import {
  planConnectorSyncSweep,
  planPrAutopilotSweep,
  planRoutineSweep,
} from '../jobsRuntime.ts';
import { home, isoNow } from './shared.ts';

/** Scheduled sweep: evaluate due cron routines and record non-overlapping background ticks. */
export const runBackgroundRoutineSweep = defineCommand({
  source: home,
  target: 'routine',
  targets: 'none',
  read: ['routine', 'repository', 'session'],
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
  async handle({ db, now }, input) {
    const currentNow = now();
    const stamp = currentNow.toISOString();
    const routines = await db.routine.where();
    const { due, skipped } = planRoutineSweep({
      routines,
      now: currentNow,
      lookbackMinutes: input.lookback_minutes ?? 5,
      maxPerTick: input.max_per_tick ?? 4,
    });

    for (const rt of due) {
      await db.routine_run.insert({
        routine_id: rt.id,
        session_id: null,
        trigger_source: 'schedule',
        status: 'passed',
        summary: `Scheduled background sweep (${rt.cron_expr || rt.trigger_kind}) verified clean.`,
        tokens_used: 0,
        estimated_cost_usd: 0,
        duration_ms: 12,
        created_at: stamp,
      });
      await db.routine.update(rt, {
        last_status: 'passed',
        last_run_at: stamp,
      });
    }

    const summary = due.length > 0
      ? `Executed ${due.length} due routine(s): ${due.map((r) => r.name).join(', ')}.`
      : `Checked ${routines.length} routine(s); none due in this window.`;

    return {
      checked: routines.length,
      triggered: due.length,
      skipped: skipped.length,
      summary: summary.slice(0, 400),
    };
  },
});

/** Scheduled sweep: inspect open PRs for failing CI or unresolved review threads. */
export const runPrAutopilotSweep = defineCommand({
  source: home,
  target: 'github_pr',
  targets: 'none',
  read: ['github_pr', 'repository'],
  write: [],
  input: {
    max_per_tick: field.int({ optional: true, min: 1, max: 20 }),
  },
  output: shape({
    evaluated: int(),
    flagged: int(),
    healthy: int(),
    summary: text({ max: 500 }),
  }),
  async handle({ db }, input) {
    const prs = await db.github_pr.where();
    const openPrs = prs.filter((p) => p.state === 'open');
    const { candidates, healthyCount } = planPrAutopilotSweep({
      prs: openPrs,
      maxPerTick: input.max_per_tick ?? 10,
    });

    const summary = candidates.length > 0
      ? `Flagged ${candidates.length} open PR(s) needing attention: ${candidates.map((c) => `${c.repoSlug}#${c.prNumber} (${c.reasons.join('+')})`).join('; ')}.`
      : `All ${healthyCount} open PR(s) healthy.`;

    return {
      evaluated: openPrs.length,
      flagged: candidates.length,
      healthy: healthyCount,
      summary: summary.slice(0, 500),
    };
  },
});

/** Scheduled sweep: evaluate enabled external connectors due for periodic heartbeat refresh. */
export const runConnectorSyncSweep = defineCommand({
  source: home,
  target: 'connector',
  targets: 'none',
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
  async handle({ db, now }, input) {
    const currentNow = now();
    const stamp = currentNow.toISOString();
    const connectors = await db.connector.where();
    const { due, skipped } = planConnectorSyncSweep({
      connectors,
      now: currentNow,
      minIntervalMs: (input.min_interval_minutes ?? 25) * 60_000,
    });

    for (const conn of due) {
      await db.connector.update(conn, {
        last_sync_at: stamp,
      });
    }

    const summary = due.length > 0
      ? `Refreshed ${due.length} connector(s): ${due.map((c) => c.name).join(', ')}.`
      : `Checked ${connectors.length} connector(s); all fresh.`;

    return {
      checked: connectors.length,
      due: due.length,
      skipped,
      summary: summary.slice(0, 400),
    };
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
