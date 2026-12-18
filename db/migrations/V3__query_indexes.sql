-- Composite indexes for hot sorted workbench queries (Wave 81).
CREATE INDEX IF NOT EXISTS approval_status_id_desc ON approval(status, id DESC);
CREATE INDEX IF NOT EXISTS approval_session_status_id_desc ON approval(session_id, status, id DESC);
CREATE INDEX IF NOT EXISTS session_archived_updated_desc ON session(archived, updated_at DESC);
CREATE INDEX IF NOT EXISTS message_session_id_desc ON message(session_id, id DESC);
CREATE INDEX IF NOT EXISTS tool_call_session_created_desc ON tool_call(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS github_pr_state_updated_desc ON github_pr(state, updated_at DESC);
CREATE INDEX IF NOT EXISTS routine_run_routine_created_desc ON routine_run(routine_id, created_at DESC);
