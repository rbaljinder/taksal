-- Taksal schema (Mistri 1.4.0). SQLite-first, Postgres-ready.
-- Change tables here, then update migrations and run `mistri migrate up --app .`.

CREATE TABLE repository (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  local_path TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  setup_script TEXT,
  remote_url TEXT,
  active BOOLEAN NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  watched BOOLEAN NOT NULL DEFAULT 1 CHECK (watched IN (0, 1))
);

CREATE TABLE provider_account (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'anthropic' CHECK (
    provider IN (
      'anthropic',
      'openai',
      'google',
      'openai_compatible',
      'acp_claude',
      'acp_codex',
      'acp_gemini',
      'cli_claude',
      'cli_codex'
    )
  ),
  model_id TEXT NOT NULL,
  base_url TEXT,
  api_key_env TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 1,
  tier TEXT NOT NULL DEFAULT 'balanced' CHECK (tier IN ('flagship', 'balanced', 'fast')),
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'rate_limited', 'disabled')),
  cooldown_until DATETIME,
  requests_used INTEGER DEFAULT 0,
  tokens_used INTEGER DEFAULT 0
);

CREATE TABLE workspace (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repository_id INTEGER NOT NULL REFERENCES repository(id),
  name TEXT NOT NULL,
  branch TEXT NOT NULL UNIQUE,
  base_branch TEXT NOT NULL DEFAULT 'main',
  worktree_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('provisioning', 'ready', 'running', 'needs_review', 'merged', 'archived')),
  files_changed INTEGER DEFAULT 0,
  insertions INTEGER DEFAULT 0,
  deletions INTEGER DEFAULT 0,
  diff_summary TEXT,
  pr_url TEXT,
  is_race_winner BOOLEAN NOT NULL DEFAULT 0 CHECK (is_race_winner IN (0, 1)),
  created_at DATETIME NOT NULL
);

CREATE TABLE session (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  parent_session_id INTEGER REFERENCES session(id),
  title TEXT NOT NULL,
  agent_role TEXT NOT NULL DEFAULT 'lead' CHECK (agent_role IN ('lead', 'coder', 'researcher', 'reviewer', 'cli_worker')),
  runtime_kind TEXT NOT NULL DEFAULT 'native' CHECK (runtime_kind IN ('native', 'acp_claude', 'acp_codex', 'acp_gemini', 'acp_custom')),
  permission_mode TEXT NOT NULL DEFAULT 'ask' CHECK (permission_mode IN ('plan', 'ask', 'auto')),
  provider_account_id INTEGER REFERENCES provider_account(id),
  model_override TEXT,
  race_group TEXT,
  acp_session_id TEXT,
  checkpoint_json TEXT,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'running', 'awaiting_approval', 'completed', 'failed', 'stopped')),
  turns_count INTEGER DEFAULT 0,
  tokens_used INTEGER DEFAULT 0,
  input_tokens INTEGER DEFAULT 0,
  cached_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  tokens_saved INTEGER DEFAULT 0,
  estimated_cost_usd REAL DEFAULT 0,
  token_budget INTEGER DEFAULT 250000,
  auto_compact_pct INTEGER DEFAULT 70,
  last_error TEXT,
  pinned BOOLEAN NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  archived BOOLEAN NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  full_access BOOLEAN NOT NULL DEFAULT 0 CHECK (full_access IN (0, 1)),
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
);

CREATE TABLE session_workspace (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  role TEXT NOT NULL DEFAULT 'secondary' CHECK (role IN ('primary', 'secondary')),
  alias TEXT NOT NULL,
  added_by TEXT NOT NULL DEFAULT 'user' CHECK (added_by IN ('user', 'agent', 'auto')),
  created_at DATETIME NOT NULL,
  UNIQUE(session_id, workspace_id)
);

CREATE TABLE message (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'assistant', 'steer', 'tool', 'system')),
  content TEXT NOT NULL,
  reasoning TEXT,
  tool_name TEXT,
  model_used TEXT,
  tokens INTEGER DEFAULT 0,
  input_tokens INTEGER DEFAULT 0,
  cached_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  created_at DATETIME NOT NULL
);

CREATE TABLE approval (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  call_id TEXT,
  tool_name TEXT NOT NULL,
  command_preview TEXT NOT NULL,
  risk_level TEXT NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low', 'medium', 'high')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'expired')),
  decision_note TEXT,
  decided_by TEXT,
  created_at DATETIME NOT NULL,
  decided_at DATETIME
);

CREATE TABLE diff_comment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  session_id INTEGER REFERENCES session(id),
  file_path TEXT NOT NULL,
  line_number INTEGER NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sent_to_agent', 'resolved')),
  created_at DATETIME NOT NULL
);

CREATE TABLE plan_step (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  position INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'blocked', 'skipped')),
  detail TEXT,
  updated_at DATETIME NOT NULL
);

CREATE TABLE tool_call (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  call_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  label TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('running', 'completed', 'failed')),
  input_json TEXT,
  output_preview TEXT,
  duration_ms INTEGER DEFAULT 0,
  created_at DATETIME NOT NULL
);

CREATE TABLE terminal_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  session_id INTEGER REFERENCES session(id),
  command TEXT NOT NULL,
  output TEXT NOT NULL,
  exit_code INTEGER DEFAULT 0,
  created_at DATETIME NOT NULL
);

CREATE TABLE session_process (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  kind TEXT NOT NULL DEFAULT 'process' CHECK (kind IN ('process', 'docker', 'compose', 'discovered')),
  name TEXT NOT NULL,
  command TEXT NOT NULL,
  pid INTEGER,
  pgid INTEGER,
  container_id TEXT,
  compose_project TEXT,
  port INTEGER,
  preview_url TEXT,
  status TEXT NOT NULL DEFAULT 'starting' CHECK (status IN ('starting', 'running', 'healthy', 'unhealthy', 'stopped', 'failed')),
  log_tail TEXT,
  started_at DATETIME NOT NULL,
  stopped_at DATETIME
);

CREATE TABLE session_context_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  kind TEXT NOT NULL DEFAULT 'file' CHECK (kind IN ('file', 'spec', 'skill', 'plugin', 'note', 'compaction')),
  ref TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT,
  tokens_est INTEGER DEFAULT 0,
  pinned BOOLEAN NOT NULL DEFAULT 1 CHECK (pinned IN (0, 1)),
  enabled BOOLEAN NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at DATETIME NOT NULL
);

CREATE TABLE visual_snapshot (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  process_id INTEGER REFERENCES session_process(id),
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  viewport TEXT NOT NULL DEFAULT 'desktop' CHECK (viewport IN ('desktop', 'tablet', 'mobile')),
  width INTEGER NOT NULL DEFAULT 1280,
  height INTEGER NOT NULL DEFAULT 800,
  color_scheme TEXT NOT NULL DEFAULT 'dark' CHECK (color_scheme IN ('dark', 'light')),
  http_status INTEGER DEFAULT 200,
  console_errors_count INTEGER DEFAULT 0,
  failed_requests_count INTEGER DEFAULT 0,
  diagnostics_json TEXT,
  image_data_url TEXT,
  created_by TEXT NOT NULL DEFAULT 'user' CHECK (created_by IN ('agent', 'user', 'verify')),
  created_at DATETIME NOT NULL
);

CREATE TABLE verification_run (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES session(id),
  workspace_id INTEGER NOT NULL REFERENCES workspace(id),
  spec_path TEXT NOT NULL DEFAULT 'SPEC.md',
  status TEXT NOT NULL DEFAULT 'passed' CHECK (status IN ('passed', 'failed', 'warning')),
  passed_checks INTEGER DEFAULT 0,
  total_checks INTEGER DEFAULT 0,
  console_errors INTEGER DEFAULT 0,
  viewports_captured INTEGER DEFAULT 0,
  duration_ms INTEGER DEFAULT 0,
  checks_json TEXT,
  summary TEXT,
  created_at DATETIME NOT NULL
);

CREATE TABLE routine (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repository_id INTEGER NOT NULL REFERENCES repository(id),
  name TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL DEFAULT 'visual_qa' CHECK (kind IN ('visual_qa', 'ci_triage', 'security_audit', 'cleanup', 'custom')),
  trigger_kind TEXT NOT NULL DEFAULT 'schedule' CHECK (trigger_kind IN ('schedule', 'on_ci_fail', 'on_pr_comment', 'manual')),
  cron_expr TEXT,
  prompt TEXT NOT NULL,
  permission_mode TEXT NOT NULL DEFAULT 'ask' CHECK (permission_mode IN ('plan', 'ask')),
  token_budget INTEGER DEFAULT 120000,
  enabled BOOLEAN NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  last_status TEXT NOT NULL DEFAULT 'idle' CHECK (last_status IN ('idle', 'passed', 'warning', 'failed')),
  last_run_at DATETIME,
  created_at DATETIME NOT NULL
);

CREATE TABLE routine_run (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  routine_id INTEGER NOT NULL REFERENCES routine(id),
  session_id INTEGER REFERENCES session(id),
  workspace_id INTEGER REFERENCES workspace(id),
  status TEXT NOT NULL DEFAULT 'passed' CHECK (status IN ('passed', 'warning', 'failed')),
  trigger_source TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual', 'schedule', 'event')),
  tokens_used INTEGER DEFAULT 0,
  estimated_cost_usd REAL DEFAULT 0,
  duration_ms INTEGER DEFAULT 0,
  findings_count INTEGER DEFAULT 0,
  summary TEXT,
  created_at DATETIME NOT NULL
);

CREATE TABLE github_pr (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repository_id INTEGER REFERENCES repository(id),
  repo_slug TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'outbound' CHECK (direction IN ('outbound', 'inbound')),
  head_branch TEXT NOT NULL,
  base_branch TEXT NOT NULL DEFAULT 'main',
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'draft', 'merged', 'closed')),
  review_decision TEXT NOT NULL DEFAULT 'review_required' CHECK (review_decision IN ('approved', 'changes_requested', 'review_required', 'commented')),
  ci_status TEXT NOT NULL DEFAULT 'pending' CHECK (ci_status IN ('passing', 'failing', 'pending', 'none')),
  unresolved_comments INTEGER DEFAULT 0,
  additions INTEGER DEFAULT 0,
  deletions INTEGER DEFAULT 0,
  changed_files INTEGER DEFAULT 0,
  pr_url TEXT NOT NULL,
  checks_json TEXT,
  threads_json TEXT,
  updated_at DATETIME NOT NULL,
  head_sha TEXT,
  UNIQUE(repo_slug, pr_number)
);

CREATE TABLE connector (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'jira', 'confluence', 'slack', 'teams')),
  name TEXT NOT NULL,
  base_url TEXT,
  credential_env TEXT NOT NULL,
  channel_or_project TEXT,
  status TEXT NOT NULL DEFAULT 'configured' CHECK (status IN ('connected', 'configured', 'disconnected', 'error')),
  notify_approvals BOOLEAN NOT NULL DEFAULT 1 CHECK (notify_approvals IN (0, 1)),
  notify_routines BOOLEAN NOT NULL DEFAULT 1 CHECK (notify_routines IN (0, 1)),
  notify_prs BOOLEAN NOT NULL DEFAULT 1 CHECK (notify_prs IN (0, 1)),
  enabled BOOLEAN NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  last_sync_at DATETIME,
  created_at DATETIME NOT NULL
);

CREATE TABLE external_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  connector_id INTEGER NOT NULL REFERENCES connector(id),
  provider TEXT NOT NULL CHECK (provider IN ('github', 'jira', 'confluence', 'slack', 'teams')),
  kind TEXT NOT NULL DEFAULT 'issue' CHECK (kind IN ('notification', 'issue', 'doc', 'thread')),
  external_key TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  url TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('unread', 'open', 'in_progress', 'pinned', 'resolved')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  body_markdown TEXT,
  repo_slug TEXT,
  session_id INTEGER REFERENCES session(id),
  updated_at DATETIME NOT NULL,
  UNIQUE(provider, external_key)
);

CREATE INDEX workspace_repository_id ON workspace(repository_id);
CREATE INDEX session_workspace_id ON session(workspace_id);
CREATE INDEX session_parent_session_id ON session(parent_session_id);
CREATE INDEX session_provider_account_id ON session(provider_account_id);
CREATE INDEX session_workspace_session_id ON session_workspace(session_id);
CREATE INDEX session_workspace_workspace_id ON session_workspace(workspace_id);
CREATE INDEX message_session_id ON message(session_id);
CREATE INDEX approval_session_id ON approval(session_id);
CREATE INDEX approval_workspace_id ON approval(workspace_id);
CREATE INDEX diff_comment_workspace_id ON diff_comment(workspace_id);
CREATE INDEX diff_comment_session_id ON diff_comment(session_id);
CREATE INDEX plan_step_session_id ON plan_step(session_id);
CREATE INDEX tool_call_session_id ON tool_call(session_id);
CREATE INDEX terminal_log_workspace_id ON terminal_log(workspace_id);
CREATE INDEX terminal_log_session_id ON terminal_log(session_id);
CREATE INDEX session_process_session_id ON session_process(session_id);
CREATE INDEX session_process_workspace_id ON session_process(workspace_id);
CREATE INDEX session_context_item_session_id ON session_context_item(session_id);
CREATE INDEX visual_snapshot_session_id ON visual_snapshot(session_id);
CREATE INDEX visual_snapshot_workspace_id ON visual_snapshot(workspace_id);
CREATE INDEX verification_run_session_id ON verification_run(session_id);
CREATE INDEX verification_run_workspace_id ON verification_run(workspace_id);
CREATE INDEX routine_repository_id ON routine(repository_id);
CREATE INDEX routine_run_routine_id ON routine_run(routine_id);
CREATE INDEX routine_run_session_id ON routine_run(session_id);
CREATE INDEX github_pr_repository_id ON github_pr(repository_id);
CREATE INDEX external_item_connector_id ON external_item(connector_id);
CREATE INDEX external_item_session_id ON external_item(session_id);
