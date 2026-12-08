#!/usr/bin/env node
/**
 * Seed Taksal (Mistri 1.4.0) with rich multi-agent engineering data:
 * - Registered repositories with setup scripts
 * - Multi-provider + ACP v1 failover pool (Anthropic, Gemini, OpenAI, Claude ACP, Codex ACP)
 * - Parallel isolated Git worktrees (including a Race comparison pair)
 * - Lead sessions + hierarchical child sub-agents (researcher & reviewer)
 * - Structured plan steps (<PlanView>), tool call telemetry (<ToolCallInspector>),
 *   ANSI-colored worktree terminal logs (<TerminalOutput>), Needs You approvals (<ApprovalQueue>),
 *   and inline diff comments (<DiffSurface>)
 */
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

const dbPath = resolve(process.cwd(), process.env.TAKSAL_DB ?? 'taksal.db');
const db = new DatabaseSync(dbPath);

const now = new Date();
const ago = (mins) => new Date(now.getTime() - mins * 60_000).toISOString();

db.exec('PRAGMA foreign_keys = OFF;');
db.exec(
  'DELETE FROM external_item; DELETE FROM connector; DELETE FROM github_pr; DELETE FROM routine_run; DELETE FROM routine; DELETE FROM verification_run; DELETE FROM visual_snapshot; DELETE FROM session_context_item; DELETE FROM session_process; DELETE FROM terminal_log; DELETE FROM tool_call; DELETE FROM plan_step; DELETE FROM diff_comment; DELETE FROM approval; DELETE FROM message; DELETE FROM session_workspace; DELETE FROM session; DELETE FROM workspace; DELETE FROM provider_account; DELETE FROM repository;',
);
db.exec(
  "DELETE FROM sqlite_sequence WHERE name IN ('external_item','connector','github_pr','routine_run','routine','verification_run','visual_snapshot','session_context_item','session_process','terminal_log','tool_call','plan_step','diff_comment','approval','message','session_workspace','session','workspace','provider_account','repository');",
);
db.exec('PRAGMA foreign_keys = ON;');

const insertRepo = db.prepare(`
  INSERT INTO repository (name, slug, local_path, default_branch, setup_script, remote_url, active)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
const r1 = insertRepo.run(
  'Taksal Core',
  'taksal-core',
  resolve(process.cwd()),
  'main',
  'npm install --prefer-offline',
  'https://github.com/rbaljinder/taksal',
  1,
).lastInsertRowid;
const r2 = insertRepo.run(
  'Mistri Platform',
  'mistri-platform',
  resolve(process.cwd(), '.taksal/repos/mistri'),
  'main',
  'npm install',
  'https://github.com/rbaljinder/mistri',
  1,
).lastInsertRowid;

const insertProvider = db.prepare(`
  INSERT INTO provider_account (name, provider, model_id, base_url, api_key_env, priority, status, cooldown_until, requests_used, tokens_used)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const p1 = insertProvider.run('Claude Sonnet 4.6 (Primary)', 'anthropic', 'claude-sonnet-4-6', null, 'ANTHROPIC_API_KEY', 1, 'ready', null, 42, 184200).lastInsertRowid;
const p2 = insertProvider.run('Gemini 2.5 Pro (Failover)', 'google', 'gemini-2.5-pro', null, 'GEMINI_API_KEY', 2, 'ready', null, 19, 92400).lastInsertRowid;
insertProvider.run('GPT-5 Codex (Failover)', 'openai', 'gpt-5', 'https://api.openai.com/v1', 'OPENAI_API_KEY', 3, 'rate_limited', new Date(now.getTime() + 15 * 60_000).toISOString(), 61, 241800);
insertProvider.run('Claude Code (ACP v1)', 'acp_claude', 'claude-code-acp', null, 'ANTHROPIC_API_KEY', 4, 'ready', null, 11, 44200);
insertProvider.run('OpenAI Codex (ACP v1)', 'acp_codex', 'codex-acp', null, 'OPENAI_API_KEY', 5, 'ready', null, 7, 26100);
insertProvider.run('Gemini CLI (ACP v1)', 'acp_gemini', 'gemini-acp', null, 'GEMINI_API_KEY', 6, 'ready', null, 4, 15800);

const insertWs = db.prepare(`
  INSERT INTO workspace (repository_id, name, branch, base_branch, worktree_path, status, files_changed, insertions, deletions, diff_summary, pr_url, is_race_winner, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const w1 = insertWs.run(
  r1,
  'Worktree Diff Reviewer',
  'feat/diff-review-feedback',
  'main',
  resolve(process.cwd(), '.taksal/worktrees/taksal-core/feat-diff-review-feedback'),
  'needs_review',
  3,
  148,
  24,
  [
    '3 file(s) changed (+148 / -24) on feat/diff-review-feedback:',
    '  [M] server/worktree.ts (+62 -11)',
    '  [M] commands.ts (+48 -9)',
    '  [A] pages/workbench.page.tsx (+38 -4)',
    '',
    'diff --git a/server/worktree.ts b/server/worktree.ts',
    '--- a/server/worktree.ts',
    '+++ b/server/worktree.ts',
    '@@ -142,3 +142,6 @@ export async function inspectWorktreeDiff(worktreePath: string)',
    '   const statusRes = await sandbox.exec(\'git status --porcelain -uall\');',
    '-  const trackedDiff = (await sandbox.exec(\'git diff\')).stdout;',
    '+  const trackedDiff = (await sandbox.exec(\'git diff --no-color\')).stdout;',
    '+  const untrackedPatches: string[] = [];',
    '+  // Include untracked files in unified diff so review comments map to real line numbers.',
    '+  const capped = contentLines.slice(0, 80);',
    '   return { branch, filesChanged: files.length, insertions, deletions, files, unifiedDiff };',
    'diff --git a/commands.ts b/commands.ts',
    '--- a/commands.ts',
    '+++ b/commands.ts',
    '@@ -418,1 +418,6 @@ export const sendPrompt = defineCommand({',
    '-  async handle({ db, record, actor, now }, input) {',
    '+  sources: { taksal: [\'workspace\', \'provider_account\', \'message\'] } as const,',
    '+  async prepare({ record, sources, actor, now }, input) {',
    '+    // Runs outside SQLite write lock while streaming live SSE deltas via createAgentStreamBridge.',
    '+    const turn = await executeCodingTurn({ context, prompt: input.prompt.trim(), model, principal });',
    '+    return { turnText: turn.text, checkpointJson: turn.checkpoint ? JSON.stringify(turn.checkpoint) : null };',
    '+  },',
  ].join('\n'),
  'https://github.com/rbaljinder/taksal/pull/12',
  0,
  ago(95),
).lastInsertRowid;

const w2 = insertWs.run(
  r1,
  'Race A: Token Failover [Claude]',
  'race-a9f2/1-anthropic',
  'main',
  resolve(process.cwd(), '.taksal/worktrees/taksal-core/race-a9f2-1-anthropic'),
  'running',
  2,
  84,
  12,
  [
    '2 file(s) changed (+84 / -12) on race-a9f2/1-anthropic:',
    '  [M] server/providers.ts (+58 -8)',
    '  [A] tests/failover.test.ts (+26 -4)',
    '',
    'diff --git a/server/providers.ts b/server/providers.ts',
    '--- a/server/providers.ts',
    '+++ b/server/providers.ts',
    '@@ -210,4 +210,7 @@ export function resolveProviderChain(options) {',
    '-  return { model: withModelFallback(primary.adapter, fallbacks) };',
    '+  return {',
    '+    model: withModelFallback(primary.adapter, fallbacks, { onFallback: options.onFallback }),',
    '+  };',
  ].join('\n'),
  null,
  0,
  ago(42),
).lastInsertRowid;

const w3 = insertWs.run(
  r1,
  'Race B: Token Failover [Gemini]',
  'race-a9f2/2-google',
  'main',
  resolve(process.cwd(), '.taksal/worktrees/taksal-core/race-a9f2-2-google'),
  'needs_review',
  2,
  71,
  9,
  [
    '2 file(s) changed (+71 / -9) on race-a9f2/2-google:',
    '  [M] server/providers.ts (+49 -7)',
    '  [A] tests/failover.test.ts (+22 -2)',
    '',
    'diff --git a/server/providers.ts b/server/providers.ts',
    '--- a/server/providers.ts',
    '+++ b/server/providers.ts',
    '@@ -208,4 +208,6 @@ export function resolveProviderChain(options) {',
    '-  const eligible = accounts.filter((a) => a.status === \'ready\');',
    '+  const eligible = accounts.filter((a) => isAccountAvailable(a, nowIso));',
    '+  // Automatically skips accounts still inside rate_limited cooldown_until window.',
  ].join('\n'),
  null,
  1,
  ago(41),
).lastInsertRowid;

const w4 = insertWs.run(
  r2,
  'Agent Sandbox Adapter Seam',
  'feat/worktree-sandbox-seam',
  'main',
  resolve(process.cwd(), '.taksal/worktrees/mistri-platform/feat-worktree-sandbox-seam'),
  'needs_review',
  1,
  18,
  4,
  [
    '1 file(s) changed (+18 / -4) on feat/worktree-sandbox-seam:',
    '  [M] packages/agent-ui/src/pierreAdapter.tsx (+18 -4)',
    '',
    'diff --git a/packages/agent-ui/src/pierreAdapter.tsx b/packages/agent-ui/src/pierreAdapter.tsx',
    '--- a/packages/agent-ui/src/pierreAdapter.tsx',
    '+++ b/packages/agent-ui/src/pierreAdapter.tsx',
    '@@ -42,2 +42,7 @@ export function PierreDiffSurface(props: PierreDiffSurfaceProps) {',
    '-  const options = { theme, diffStyle };',
    '+  const options = {',
    '+    theme,',
    '+    themeType: themeMode,',
    '+    diffStyle,',
    '+    enableGutterUtility: Boolean(props.onLineComment || props.onAddToChat),',
    '+  };',
    '   return <PatchDiff patch={props.patch} options={options} />;',
  ].join('\n'),
  'https://github.com/rbaljinder/mistri/pull/190',
  0,
  ago(180),
).lastInsertRowid;

const insertSession = db.prepare(`
  INSERT INTO session (workspace_id, parent_session_id, title, agent_role, runtime_kind, permission_mode, provider_account_id, model_override, race_group, acp_session_id, checkpoint_json, status, turns_count, tokens_used, last_error, pinned, archived, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const s1 = insertSession.run(
  w1,
  null,
  'Build inline diff review + Pierre 1.7.2 adapter',
  'lead',
  'native',
  'ask',
  p1,
  'claude-sonnet-4-6',
  null,
  null,
  null,
  'awaiting_approval',
  4,
  14820,
  null,
  1,
  0,
  ago(90),
  ago(6),
).lastInsertRowid;

const s1Child = insertSession.run(
  w1,
  s1,
  'Audit diff security & worktree containment',
  'reviewer',
  'native',
  'plan',
  p2,
  'gemini-2.5-pro',
  null,
  null,
  null,
  'completed',
  2,
  4120,
  null,
  0,
  0,
  ago(25),
  ago(18),
).lastInsertRowid;

const s1CoderChild = insertSession.run(
  w1,
  s1,
  'Sync GitHub PR checks & linked PR body',
  'coder',
  'acp_claude',
  'auto',
  p1,
  'claude-sonnet-4-6',
  null,
  null,
  null,
  'running',
  2,
  3650,
  null,
  0,
  0,
  ago(12),
  ago(1),
).lastInsertRowid;

const s2 = insertSession.run(
  w2,
  null,
  'Token Failover Race — Claude Sonnet 4.6',
  'lead',
  'acp_claude',
  'auto',
  p1,
  'claude-sonnet-4-6',
  'race-a9f2',
  null,
  null,
  'running',
  3,
  9840,
  null,
  0,
  0,
  ago(40),
  ago(12),
).lastInsertRowid;

const s3 = insertSession.run(
  w3,
  null,
  'Token Failover Race — Gemini 2.5 Pro',
  'lead',
  'acp_gemini',
  'auto',
  p2,
  'gemini-2.5-pro',
  'race-a9f2',
  null,
  null,
  'completed',
  3,
  8910,
  null,
  0,
  0,
  ago(40),
  ago(14),
).lastInsertRowid;

const insertSw = db.prepare(`
  INSERT INTO session_workspace (session_id, workspace_id, role, alias, added_by, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
insertSw.run(s1, w1, 'primary', 'taksal-core', 'auto', ago(90));
insertSw.run(s1, w4, 'secondary', 'mistri-platform', 'agent', ago(30));
insertSw.run(s1Child, w1, 'primary', 'taksal-core', 'auto', ago(25));
insertSw.run(s1Child, w4, 'secondary', 'mistri-platform', 'auto', ago(25));
insertSw.run(s1CoderChild, w1, 'primary', 'taksal-core', 'auto', ago(12));
insertSw.run(s1CoderChild, w4, 'secondary', 'mistri-platform', 'auto', ago(12));
insertSw.run(s2, w2, 'primary', 'taksal-core', 'auto', ago(40));
insertSw.run(s3, w3, 'primary', 'taksal-core', 'auto', ago(40));

const insertMsg = db.prepare(`
  INSERT INTO message (session_id, role, content, reasoning, tool_name, model_used, tokens, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);
insertMsg.run(s1, 'user', 'Wire inline diff review comments into active agent sessions and migrate tool approvals to native pause/resume.', null, null, null, 0, ago(88));
insertMsg.run(
  s1,
  'assistant',
  'Wired inline diff review comments into active sessions and moved tool approvals onto native pause/resume:\n\n- **Worktree sandbox** (`server/worktree.ts`): Switched to `@mistriwork/acp` `createWorktreeSandbox` so file writes and git diffs stay path-contained inside the branch worktree.\n- **Non-blocking turns** (`commands.ts`): Split `sendPrompt` and `approveRequest` into two-phase `prepare()` → `handle()` hooks so SQLite write locks never block while models stream.\n- **Inline gutter comments** (`packages/agent-ui/pierreAdapter.tsx`): Enabled Pierre `1.7.2` gutter actions to send line-level review feedback straight back to the session.',
  'Checked path traversal containment and two-phase prepare() transaction boundaries before editing commands.ts.',
  'list_files, git_diff, delegate',
  'claude-sonnet-4-6',
  5420,
  ago(60),
);
insertMsg.run(s1, 'steer', 'Also cap untracked file diff previews at 80 lines so generated assets never blow up context.', null, null, null, 0, ago(30));
insertMsg.run(
  s1,
  'assistant',
  '**Reviewer audit (3 files):** Path containment and untracked 80-line preview cap look clean — 0 security or secret-leak findings. Recommend running the full test suite before committing.',
  null,
  'subagent:reviewer',
  'gemini-2.5-pro',
  4120,
  ago(18),
);
insertMsg.run(
  s1,
  'assistant',
  'Applied the **80-line cap** for untracked previews in `server/worktree.ts` and folded in the reviewer check.\n\n**Next step:** Approve the shell check below so I can verify the worktree status and run tests before committing.',
  'Waiting for operator approval before executing shell verification.',
  'run_shell',
  'claude-sonnet-4-6',
  3280,
  ago(6),
);
insertMsg.run(s1CoderChild, 'user', 'Sync GitHub PR #12 checks and generate cross-linked multi-repo PR bodies for taksal-core + mistri-platform.', null, null, null, 0, ago(11));
insertMsg.run(s1CoderChild, 'assistant', 'Synced CI checks across `taksal-core` and `mistri-platform` and updated cross-linked PR descriptions (`#12 ↔ #190`).', null, 'git_diff, run_shell', 'claude-sonnet-4-6', 1840, ago(2));
insertMsg.run(s2, 'assistant', 'Implemented `withModelFallback` cooldown tracking and added hermetic failover tests — 429 provider errors fail over cleanly and record `cooldown_until`.', 'Verified 429 ModelUnavailable switches providers cleanly and records cooldown_until.', 'git_diff, write_file', 'claude-sonnet-4-6', 9840, ago(12));

const insertPlan = db.prepare(`
  INSERT INTO plan_step (session_id, position, title, status, detail, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
insertPlan.run(s1, 1, 'Replace custom worktree sandbox with @mistriwork/acp createWorktreeSandbox', 'completed', 'Removed 387 LOC custom sandbox and preserved untracked diff hunks.', ago(72));
insertPlan.run(s1, 2, 'Upgrade commands.ts to two-phase prepare() -> handle() with SSE streaming', 'completed', 'Wired createAgentStreamBridge so live deltas stream into page.useAgentStream.', ago(45));
insertPlan.run(s1, 3, 'Wire native beforeTool { pause } + resumeAgentTurn approval loop', 'completed', 'Checkpoint stored in session.checkpoint_json and resumed on approve/deny.', ago(24));
insertPlan.run(s1, 4, 'Run full worktree verification suite (node --test)', 'in_progress', 'Waiting on operator approval in Needs You queue.', ago(6));
insertPlan.run(s1, 5, 'Commit clean diff and open PR preview', 'pending', 'Will stage changes via commitWorkspace once tests pass.', ago(6));

const insertTool = db.prepare(`
  INSERT INTO tool_call (session_id, call_id, tool_name, label, status, input_json, output_preview, duration_ms, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertTool.run(s1, 'tc_1', 'list_files', 'Listed 28 worktree files', 'completed', JSON.stringify({ limit: 80 }), 'app.ts, commands.ts, resources.ts, server/agent.ts, server/worktree.ts, pages/workbench.page.tsx', 18, ago(62));
insertTool.run(s1, 'tc_2', 'git_diff', 'Git diff: 3 files (+148/-24)', 'completed', JSON.stringify({}), '3 files changed (+148 / -24) on feat/diff-review-feedback', 42, ago(61));
insertTool.run(s1, 'tc_3', 'delegate', 'Delegated diff audit to reviewer sub-agent', 'completed', JSON.stringify({ agent: 'reviewer', prompt: 'Audit diff security & path containment' }), 'Path containment verified; no secret leaks found.', 1420, ago(20));
insertTool.run(s1, 'tc_4', 'run_shell', 'Paused for operator approval: git status --short', 'running', JSON.stringify({ command: 'git status --short' }), 'Awaiting Needs You sign-off', 0, ago(6));

const insertTerm = db.prepare(`
  INSERT INTO terminal_log (workspace_id, session_id, command, output, exit_code, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
insertTerm.run(
  w1,
  s1,
  'npx @mistriwork/mistri check --app . --design --warnings --brief',
  '\x1b[32m✓\x1b[0m Schema, resources, views, commands, and workbench bundle verified (\x1b[32m0 errors, 0 warnings\x1b[0m)',
  0,
  ago(22),
);
insertTerm.run(
  w1,
  s1,
  'node --test tests/taksal.test.ts',
  '\x1b[32m✔\x1b[0m createWorktreeSandbox containment & diff (41ms)\n\x1b[32m✔\x1b[0m withModelFallback onFallback failover (12ms)\n\x1b[32m✔\x1b[0m native beforeTool { pause } + resumeAgentTurn round-trip (68ms)\n\x1b[36m# pass 3 · fail 0\x1b[0m',
  0,
  ago(14),
);

const insertApproval = db.prepare(`
  INSERT INTO approval (session_id, workspace_id, call_id, tool_name, command_preview, risk_level, status, decision_note, decided_by, created_at, decided_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertApproval.run(
  s1,
  w1,
  'tc_4',
  'run_shell',
  JSON.stringify({ tool: 'run_shell', input: { command: 'git status --short' } }),
  'medium',
  'pending',
  null,
  null,
  ago(6),
  null,
);
insertApproval.run(
  s1,
  w1,
  'tc_0',
  'edit_file',
  JSON.stringify({ tool: 'edit_file', input: { path: 'server/worktree.ts', old_text: '// todo', new_text: '// verified' } }),
  'low',
  'approved',
  'Scoped strictly to worktree sandbox.',
  'owner@local',
  ago(52),
  ago(50),
);

const insertComment = db.prepare(`
  INSERT INTO diff_comment (workspace_id, session_id, file_path, line_number, body, status, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);
insertComment.run(
  w1,
  s1,
  'server/worktree.ts',
  148,
  'Cap untracked file diff preview at 80 lines so huge generated files never blow up the context window.',
  'open',
  ago(15),
);
insertComment.run(
  w3,
  null,
  'server/providers.ts',
  214,
  'Ensure cooldown_until compares ISO timestamps in UTC consistently.',
  'sent_to_agent',
  ago(20),
);

const insertProcess = db.prepare(`
  INSERT INTO session_process (
    session_id, workspace_id, kind, name, command, pid, pgid, container_id, compose_project, port, preview_url, status, log_tail, started_at, stopped_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertProcess.run(
  s1,
  w1,
  'process',
  'web-preview',
  'npx mistri --app . --port $PORT',
  null,
  null,
  null,
  `taksal-s${s1}-w${w1}`,
  4200,
  'http://127.0.0.1:4200',
  'stopped',
  'Ready to start isolated test app on deterministic worktree port 4200 (click Start or launch any dev server).',
  ago(18),
  ago(4),
);
insertProcess.run(
  s1,
  w1,
  'docker',
  'postgres-dev',
  'docker run -d --name taksal-s1-pg -p 4202:5432 -e POSTGRES_PASSWORD=dev postgres:16-alpine',
  null,
  null,
  'c8a1f39b4e12',
  `taksal-s${s1}-w${w1}`,
  4202,
  null,
  'stopped',
  'PostgreSQL 16 test container scoped to COMPOSE_PROJECT_NAME=taksal-s1-w1 with label taksal.session=1.',
  ago(16),
  ago(3),
);

const insertContextItem = db.prepare(`
  INSERT INTO session_context_item (session_id, kind, ref, title, content, tokens_est, pinned, enabled, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertContextItem.run(
  s1,
  'spec',
  'SPEC.md',
  'SPEC.md (Code & Runtime Contract)',
  'Pairs close Pierre diff inspection with runnable git/test checks and Desktop/Tablet/Mobile visual verification.',
  210,
  1,
  1,
  ago(14),
);
insertContextItem.run(
  s1,
  'file',
  'server/worktree.ts',
  'server/worktree.ts',
  'Worktree sandbox containment, untracked diff cap at 80 lines, and per-file revert guards.',
  480,
  1,
  1,
  ago(12),
);
insertContextItem.run(
  s1,
  'skill',
  'visual-qa',
  'visual-qa (.taksal/skills)',
  'Capture Desktop (1280), Tablet (768), and Mobile (390) screenshots and verify zero console/network errors.',
  76,
  1,
  1,
  ago(11),
);

const insertVerification = db.prepare(`
  INSERT INTO verification_run (
    session_id, workspace_id, spec_path, status, passed_checks, total_checks, console_errors, viewports_captured, duration_ms, checks_json, summary, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertVerification.run(
  s1,
  w1,
  'SPEC.md',
  'passed',
  2,
  2,
  0,
  0,
  412,
  JSON.stringify([
    {
      kind: 'diff',
      name: 'Code Diff & Secret Hygiene',
      status: 'passed',
      detail: '2 file(s) changed (+10/-2) on feat/diff-review-feedback; 0 leaked secrets.',
      durationMs: 84,
      files: ['server/worktree.ts', 'commands.ts'],
    },
    {
      kind: 'shell',
      name: 'Shell: git status --short',
      status: 'passed',
      detail: 'exit 0 · worktree clean and ready for multi-viewport preview verification.',
      durationMs: 328,
    },
  ]),
  '2/2 checks passed · 0 console error(s) · ready for multi-viewport visual capture (SPEC.md).',
  ago(6),
);
insertVerification.run(
  s2,
  w2,
  'SPEC.md',
  'passed',
  3,
  3,
  0,
  3,
  1840,
  JSON.stringify([
    {
      kind: 'diff',
      name: 'Code Diff & Secret Hygiene',
      status: 'passed',
      detail: '2 file(s) changed (+84/-12) on race-a9f2/1-anthropic; 0 leaked secrets.',
      durationMs: 75,
      files: ['server/providers.ts', 'tests/failover.test.ts'],
    },
    {
      kind: 'shell',
      name: 'Shell: node --test tests/failover.test.ts',
      status: 'passed',
      detail: 'exit 0 · 6/6 failover & cooldown UTC tests passed.',
      durationMs: 490,
    },
    {
      kind: 'preview',
      name: 'Preview / (desktop/tablet/mobile)',
      status: 'passed',
      detail: '3 viewport(s) rendered HTTP 200 with 0 console/network errors.',
      durationMs: 1275,
    },
  ]),
  '3/3 checks passed · 0 console error(s) · 3 viewport(s) verified (SPEC.md).',
  ago(9),
);
insertVerification.run(
  s3,
  w3,
  'SPEC.md',
  'warning',
  2,
  3,
  1,
  2,
  1620,
  JSON.stringify([
    {
      kind: 'diff',
      name: 'Code Diff & Secret Hygiene',
      status: 'passed',
      detail: '2 file(s) changed (+71/-9) on race-a9f2/2-google; 0 leaked secrets.',
      durationMs: 68,
      files: ['server/providers.ts', 'tests/failover.test.ts'],
    },
    {
      kind: 'shell',
      name: 'Shell: node --test tests/failover.test.ts',
      status: 'passed',
      detail: 'exit 0 · 6/6 failover tests passed.',
      durationMs: 410,
    },
    {
      kind: 'preview',
      name: 'Preview / (desktop/mobile)',
      status: 'warning',
      detail: '1 console warning on 390px mobile viewport.',
      durationMs: 1142,
    },
  ]),
  '2/3 checks passed · 1 console error(s) · 2 viewport(s) verified (SPEC.md).',
  ago(8),
);

// Populate split token / prompt-cache / pruning-savings telemetry and provider tiers.
db.exec(`
  UPDATE provider_account SET tier = 'flagship' WHERE model_id LIKE '%sonnet%' OR model_id LIKE '%opus%' OR model_id LIKE '%gpt-5%';
  UPDATE provider_account SET tier = 'fast' WHERE model_id LIKE '%flash%' OR model_id LIKE '%haiku%' OR model_id LIKE '%mini%';
`);
const updateSessionEfficiency = db.prepare(`
  UPDATE session
  SET input_tokens = ?, cached_tokens = ?, output_tokens = ?, tokens_saved = ?, estimated_cost_usd = ?, token_budget = ?, auto_compact_pct = ?
  WHERE id = ?
`);
updateSessionEfficiency.run(11400, 7800, 3400, 4200, 0.0642, 250000, 70, s1);
updateSessionEfficiency.run(4200, 2900, 1100, 1450, 0.0048, 120000, 70, s1Child);
updateSessionEfficiency.run(6800, 4400, 1900, 2100, 0.0365, 180000, 70, s1CoderChild);
updateSessionEfficiency.run(14200, 9600, 4200, 5100, 0.0797, 200000, 70, s2);
updateSessionEfficiency.run(13100, 7200, 3800, 3400, 0.0463, 200000, 70, s3);

// Seed scheduled and event-driven worktree routines + recent run telemetry.
const insertRoutine = db.prepare(`
  INSERT INTO routine (
    repository_id, name, description, kind, trigger_kind, cron_expr, prompt, permission_mode, token_budget, enabled, last_status, last_run_at, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const rt1 = insertRoutine.run(
  r1,
  'Nightly Visual QA & SPEC Sweep',
  'Verifies SPEC.md checks, diff hygiene, and Desktop/Tablet/Mobile renders; alerts Inbox on regression.',
  'visual_qa',
  'schedule',
  '0 2 * * *',
  'Run verify_spec and capture_preview across desktop, tablet, and mobile viewports; report any console errors or layout regressions.',
  'plan',
  80000,
  1,
  'passed',
  ago(45),
  ago(1440),
).lastInsertRowid;

const rt2 = insertRoutine.run(
  r1,
  'CI Failure Auto-Triage',
  'Fetches failing GitHub Actions logs, reproduces locally in an isolated worktree, and queues a reviewable fix.',
  'ci_triage',
  'on_ci_fail',
  'on:github.check_failed',
  'Fetch the failing CI job log, isolate the root cause in the worktree, propose the minimal fix, and pause before pushing.',
  'ask',
  120000,
  1,
  'warning',
  ago(19),
  ago(1200),
).lastInsertRowid;

const rt3 = insertRoutine.run(
  r1,
  'Worktree Diff & Secret Hygiene Audit',
  'Scans active worktrees for leaked credentials, path-traversal risks, and missing regression tests.',
  'security_audit',
  'schedule',
  '0 9 * * 1-5',
  'Audit modified worktree files with git_diff for authorization gaps, secret leaks, and untested edge cases.',
  'plan',
  60000,
  1,
  'passed',
  ago(120),
  ago(960),
).lastInsertRowid;

const rt4 = insertRoutine.run(
  r1,
  'Orphan Process & Container Reconciler',
  'Reconciles dead PIDs and Docker containers so deterministic worktree ports stay clean.',
  'cleanup',
  'schedule',
  '*/30 * * * *',
  'Reconcile session processes and Docker containers across active worktrees.',
  'plan',
  10000,
  1,
  'passed',
  ago(12),
  ago(720),
).lastInsertRowid;

const insertRoutineRun = db.prepare(`
  INSERT INTO routine_run (
    routine_id, session_id, workspace_id, status, trigger_source, tokens_used, estimated_cost_usd, duration_ms, findings_count, summary, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertRoutineRun.run(
  rt1,
  s1,
  w1,
  'passed',
  'schedule',
  2400,
  0.0011,
  2180,
  0,
  '[Nightly Visual QA & SPEC Sweep] 3/3 checks passed · 0 console error(s) · 3 viewport(s) verified (SPEC.md).',
  ago(45),
);
insertRoutineRun.run(
  rt2,
  s1,
  w1,
  'warning',
  'event',
  1850,
  0.0009,
  1420,
  1,
  'CI Triage on feat/diff-review-feedback: 1 flaky Playwright timeout detected; fix queued for review in worktree.',
  ago(19),
);
insertRoutineRun.run(
  rt3,
  s1,
  w1,
  'passed',
  'schedule',
  1600,
  0.0007,
  640,
  0,
  '[Worktree Diff & Secret Hygiene Audit] 2/2 checks passed · 0 leaked secrets across modified files.',
  ago(120),
);
insertRoutineRun.run(
  rt4,
  s1,
  w1,
  'passed',
  'schedule',
  0,
  0,
  95,
  0,
  'Reconciled 2 session process(es); flagged 0 stale process/container entry(s).',
  ago(12),
);

// Seed GitHub Cockpit Outbound ("My PRs") + Inbound ("Review Queue") pull requests.
const insertGithubPr = db.prepare(`
  INSERT INTO github_pr (
    repository_id, repo_slug, pr_number, title, author, direction, head_branch, base_branch,
    state, review_decision, ci_status, unresolved_comments, additions, deletions, changed_files,
    pr_url, checks_json, threads_json, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertGithubPr.run(
  r1,
  'rbaljinder/taksal',
  12,
  'Build inline diff review + Pierre 1.7.2 adapter',
  'rbaljinder',
  'outbound',
  'feat/diff-review-feedback',
  'main',
  'open',
  'changes_requested',
  'passing',
  2,
  342,
  48,
  7,
  'https://github.com/rbaljinder/taksal/pull/12',
  JSON.stringify([{ name: 'check:design', status: 'passed' }, { name: 'node --test', status: 'passed' }]),
  JSON.stringify([
    { file: 'server/worktree.ts', line: 148, author: 'maya-eng', body: 'Cap untracked diff lines at 80 to keep context clean.' },
    { file: 'commands.ts', line: 418, author: 'alex-core', body: 'Move LLM execution into prepare() outside SQLite lock.' },
  ]),
  ago(14),
);
insertGithubPr.run(
  r1,
  'rbaljinder/taksal',
  15,
  'Add deterministic port allocator & Docker process tracker',
  'rbaljinder',
  'outbound',
  'feat/session-processes-preview',
  'main',
  'open',
  'approved',
  'passing',
  0,
  218,
  14,
  5,
  'https://github.com/rbaljinder/taksal/pull/15',
  JSON.stringify([{ name: 'check:design', status: 'passed' }, { name: 'playwright-qa', status: 'passed' }]),
  JSON.stringify([]),
  ago(32),
);
insertGithubPr.run(
  r1,
  'rbaljinder/taksal',
  18,
  'Stream ACP tool deltas with bounded ring buffer backpressure',
  'maya-eng',
  'inbound',
  'feat/acp-stream-backpressure',
  'main',
  'open',
  'review_required',
  'failing',
  1,
  164,
  31,
  4,
  'https://github.com/rbaljinder/taksal/pull/18',
  JSON.stringify([{ name: 'check:design', status: 'passed' }, { name: 'node --test', status: 'failed' }]),
  JSON.stringify([
    { file: 'server/agent.ts', line: 742, author: 'maya-eng', body: 'Ready for review — seeing 1 flaky stream test in CI.' },
  ]),
  ago(9),
);
insertGithubPr.run(
  r2,
  'rbaljinder/mistri-platform',
  84,
  'Persist multi-root file tree collapse state across session switches',
  'alex-core',
  'inbound',
  'fix/multi-root-tree-state',
  'main',
  'open',
  'review_required',
  'passing',
  0,
  92,
  19,
  3,
  'https://github.com/rbaljinder/mistri-platform/pull/84',
  JSON.stringify([{ name: 'build', status: 'passed' }, { name: 'vitest', status: 'passed' }]),
  JSON.stringify([]),
  ago(25),
);

// Seed Unified Connectors (GitHub, Jira, Confluence, Slack, Microsoft Teams — env-var refs only, zero raw secrets).
const insertConnector = db.prepare(`
  INSERT INTO connector (
    provider, name, base_url, credential_env, channel_or_project, status,
    notify_approvals, notify_routines, notify_prs, enabled, last_sync_at, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const cGithub = insertConnector.run(
  'github',
  'GitHub Cockpit (gh CLI)',
  'https://github.com',
  'GITHUB_TOKEN',
  'rbaljinder/taksal',
  'connected',
  0,
  0,
  1,
  1,
  ago(5),
  ago(1440),
).lastInsertRowid;
const cJira = insertConnector.run(
  'jira',
  'Engineering Jira',
  'https://acme.atlassian.net',
  'JIRA_API_TOKEN',
  'TAKS',
  'configured',
  0,
  0,
  1,
  1,
  ago(22),
  ago(1400),
).lastInsertRowid;
const cConf = insertConnector.run(
  'confluence',
  'Architecture Confluence',
  'https://acme.atlassian.net',
  'CONFLUENCE_API_TOKEN',
  'ENG',
  'configured',
  0,
  0,
  0,
  1,
  ago(40),
  ago(1380),
).lastInsertRowid;
const cSlack = insertConnector.run(
  'slack',
  'Slack #taksal-alerts',
  'https://hooks.slack.com',
  'SLACK_WEBHOOK_URL',
  '#taksal-alerts',
  'configured',
  1,
  1,
  1,
  1,
  ago(15),
  ago(1350),
).lastInsertRowid;
const cTeams = insertConnector.run(
  'teams',
  'Microsoft Teams Platform-Eng',
  'https://outlook.office.com/webhook',
  'TEAMS_WEBHOOK_URL',
  'Platform-Eng',
  'configured',
  1,
  1,
  0,
  1,
  ago(18),
  ago(1300),
).lastInsertRowid;

// Seed External Items (GitHub notifications, Jira tickets, Confluence RFCs, Slack & Teams threads).
const insertExternalItem = db.prepare(`
  INSERT INTO external_item (
    connector_id, provider, kind, external_key, title, subtitle, url, status, priority, body_markdown, repo_slug, session_id, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insertExternalItem.run(
  cGithub,
  'github',
  'notification',
  'gh-notif-18-review',
  'Review requested on PR #18: Stream ACP tool deltas with bounded ring buffer',
  'rbaljinder/taksal · review requested by @maya-eng',
  'https://github.com/rbaljinder/taksal/pull/18',
  'unread',
  'high',
  '# PR #18 Review Request\n\n@maya-eng requested your review on `feat/acp-stream-backpressure` (+164/-31 across 4 files). Note: 1 CI check is failing.',
  'rbaljinder/taksal',
  null,
  ago(9),
);
insertExternalItem.run(
  cGithub,
  'github',
  'notification',
  'gh-notif-12-changes',
  'Changes requested on PR #12: Cap untracked diff lines at 80',
  'rbaljinder/taksal · 2 unresolved review comments',
  'https://github.com/rbaljinder/taksal/pull/12',
  'unread',
  'high',
  '# PR #12 Review Feedback\n\n- `server/worktree.ts:148`: Cap untracked diff preview at 80 lines.\n- `commands.ts:418`: Keep LLM turn inside two-phase `prepare()`.',
  'rbaljinder/taksal',
  s1,
  ago(14),
);
insertExternalItem.run(
  cJira,
  'jira',
  'issue',
  'TAKS-412',
  'Add OAuth PKCE token refresh guard with UTC skew tolerance',
  'TAKS · In Sprint · Priority: High',
  'https://acme.atlassian.net/browse/TAKS-412',
  'open',
  'high',
  '# TAKS-412: OAuth PKCE Token Refresh Guard\n\n## Acceptance Criteria\n- [ ] Compare token expiry timestamps in UTC with 60s skew margin in `server/providers.ts`\n- [ ] Add unit test for concurrent refresh deduplication\n- [ ] Verify zero leaked tokens via `redactSecrets`',
  'rbaljinder/taksal',
  null,
  ago(20),
);
insertExternalItem.run(
  cJira,
  'jira',
  'issue',
  'TAKS-419',
  'Support multi-service Docker Compose port mapping in Processes drawer',
  'TAKS · Ready for Dev · Priority: Medium',
  'https://acme.atlassian.net/browse/TAKS-419',
  'open',
  'medium',
  '# TAKS-419: Docker Compose Multi-Service Port Mapping\n\n## Acceptance Criteria\n- [ ] Discover all published ports under `COMPOSE_PROJECT_NAME=taksal-s<id>-w<id>`\n- [ ] Surface web service ports in Built-In Browser Preview switcher',
  'rbaljinder/taksal',
  null,
  ago(35),
);
insertExternalItem.run(
  cConf,
  'confluence',
  'doc',
  'RFC-19',
  'Worktree Sandbox Containment & Zero-Secret Storage Policy',
  'ENG · Architecture RFC · Updated 2d ago',
  'https://acme.atlassian.net/wiki/spaces/ENG/pages/19',
  'open',
  'medium',
  '# RFC-19: Worktree Sandbox & Zero-Secret Storage\n\n1. All agent file writes must stay contained inside the active Git worktree root via `@mistriwork/acp`.\n2. Connectors and provider accounts store **only** environment variable names (`credential_env`), never raw API keys or webhook URLs in SQLite.\n3. Preview fetches must strictly validate loopback hosts (`127.0.0.1` / `localhost`) to block SSRF.',
  'rbaljinder/taksal',
  null,
  ago(55),
);
insertExternalItem.run(
  cSlack,
  'slack',
  'thread',
  'SLACK-884',
  '#eng-incidents: Intermittent 503 when canonical JSON receives undefined keys',
  'Slack · 6 replies · @oncall-sre',
  'https://slack.com/archives/C01ENG/p1733500884',
  'unread',
  'high',
  '# Slack Incident Thread #eng-incidents (SLACK-884)\n\n- **@oncall-sre**: Seeing 503 `CommandInputError` when optional command fields pass `undefined` instead of `null`.\n- **Action**: Ensure all two-phase `prepare()` return values serialize nullable fields as `null`, never `undefined`.',
  'rbaljinder/taksal',
  null,
  ago(17),
);
insertExternalItem.run(
  cTeams,
  'teams',
  'thread',
  'TEAMS-204',
  'Platform-Eng: Mobile 390px visual QA baseline for preview toolbar',
  'Microsoft Teams · 4 replies · @design-ops',
  'https://teams.microsoft.com/l/message/19:platform-eng/204',
  'open',
  'medium',
  '# Microsoft Teams Thread (TEAMS-204)\n\n- **@design-ops**: Please include `390x844` mobile screenshots in the PR verification gallery before shipping toolbar updates.',
  'rbaljinder/taksal',
  null,
  ago(28),
);

db.close();
console.log(`Seeded Taksal 1.5.1 domain data into ${dbPath}.`);
