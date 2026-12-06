/**
 * Taksal Mission Control dashboard (Signal look).
 * Surfaces Herder's "Needs You" approval queue first, alongside parallel Superset
 * worktree activity and T3 Code agent session telemetry.
 */
import { breakdown, chart, dashboard, metric, rows } from '@mistriwork/mistri/app';

export const overview = dashboard(
  'Mission Control',
  [
    metric('Needs you (approvals)', 'approval.needs_you', { width: 'third' }),
    metric('Active workspaces', 'workspace.open', { width: 'third' }),
    metric('Active routines', 'routine.enabled_routines', { width: 'third' }),
    rows('Needs you — pending tool approvals', 'approval', {
      query: 'needs_you',
      show: ['tool_name', 'risk_level', 'workspace_id.name', 'session_id.title', 'created_at'],
      sort: 'created_at desc',
      limit: 6,
      width: 'full',
    }),
    rows('Sessions — tokens, cache & cost', 'session', {
      show: ['title', 'status', 'tokens_used', 'estimated_cost_usd'],
      sort: 'updated_at desc',
      limit: 8,
      width: 'two-thirds',
    }),
    breakdown('Sessions by status', 'session', 'status', { width: 'third' }),
    rows('Scheduled & event routines', 'routine', {
      show: ['name', 'kind', 'last_status'],
      sort: 'name asc',
      limit: 6,
      width: 'half',
    }),
    rows('Recent verification scorecards', 'verification_run', {
      show: ['spec_path', 'status', 'passed_checks'],
      sort: 'created_at desc',
      limit: 6,
      width: 'half',
    }),
    rows('Provider pool & tiers', 'provider_account', {
      show: ['name', 'tier', 'status'],
      sort: 'priority asc',
      limit: 6,
      width: 'half',
    }),
    chart('Sessions by agent role', 'session', 'agent_role', {
      shape: 'donut',
      total: 'Sessions',
      width: 'half',
    }),
  ],
  { icon: 'gauge' },
);
