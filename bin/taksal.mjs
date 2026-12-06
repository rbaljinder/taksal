#!/usr/bin/env node
/**
 * Taksal CLI — Multi-agent coding IDE, GitHub PR & Multi-Repo control plane (`--json`).
 *
 * Read commands (direct SQLite, works offline):
 *   taksal status | approvals | sessions [--search "..."] [--status running] | workspaces | providers | plan | logs | comments | watch <sessionId...> [--once] [--json]
 *
 * Live write & control commands (against running Taksal server at --url / TAKSAL_URL, default http://127.0.0.1:4111):
 *   taksal prompt <sessionId> "<prompt>" [--json]
 *   taksal steer <sessionId> "<directive>" [--json]
 *   taksal rename <sessionId> "<new title>" [--role lead|coder|researcher|reviewer|cli_worker] [--json]
 *   taksal attach-repo <sessionId> <repositoryId> [--branch "..."] [--alias "..."] [--json]
 *   taksal detach-repo <sessionId> <workspaceId> [--json]
 *   taksal pr <workspaceId> --title "..." [--base main] [--draft] [--auto-commit] [--json]
 *   taksal sync-pr <workspaceId> [--no-import] [--json]
 *   taksal approve <approvalId> [--always] [--note "..."] [--json]
 *   taksal deny <approvalId> [--note "..."] [--json]
 *   taksal fork <sessionId> [--title "..."] [--worktree] [--branch "..."] [--mode plan|ask|auto] [--runtime native|acp_claude|acp_codex|acp_gemini] [--json]
 *   taksal search <workspaceId> "<query>" [--json]
 *   taksal revert <workspaceId> [filePath] [--json]
 *   taksal merge <workspaceId> [--target main] [--message "..."] [--json]
 *   taksal run <workspaceId> "<command>" [--json]
 */
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

const rawArgs = process.argv.slice(2);
const asJson = rawArgs.includes('--json');

function getFlagValue(name) {
  const idx = rawArgs.indexOf(name);
  if (idx >= 0 && idx + 1 < rawArgs.length) return rawArgs[idx + 1];
  const prefix = `${name}=`;
  const eq = rawArgs.find((a) => a.startsWith(prefix));
  return eq ? eq.slice(prefix.length) : undefined;
}

const VALUE_FLAGS = new Set([
  '--url',
  '--note',
  '--title',
  '--branch',
  '--base',
  '--alias',
  '--role',
  '--mode',
  '--runtime',
  '--target',
  '--message',
  '--search',
  '--status',
]);
const BOOL_FLAGS = new Set([
  '--json',
  '--always',
  '--worktree',
  '--draft',
  '--auto-commit',
  '--no-import',
  '--include-archived',
  '--once',
]);
const positionals = [];
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (BOOL_FLAGS.has(arg)) continue;
  if (VALUE_FLAGS.has(arg)) {
    i += 1;
    continue;
  }
  if (arg.startsWith('--')) continue;
  positionals.push(arg);
}

const cmd = positionals[0] ?? 'status';
const dbPath = resolve(process.cwd(), process.env.TAKSAL_DB ?? 'taksal.db');
const baseUrl = (getFlagValue('--url') ?? process.env.TAKSAL_URL ?? 'http://127.0.0.1:4111').replace(/\/+$/, '');

function print(data, formatter) {
  if (asJson) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }
  formatter(data);
}

function requireInt(raw, label) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Expected positive integer <${label}>, got "${raw ?? ''}".`);
  }
  return n;
}

async function runCommand(command, key, input = {}) {
  const origin = new URL(baseUrl).origin;
  const headers = { 'content-type': 'application/json', origin };

  const prepRes = await fetch(`${baseUrl}/api/commands/prepare?app=taksal`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ command, commandVersion: 1, key }),
  });
  const prepBody = await prepRes.json().catch(() => ({}));
  if (!prepRes.ok) {
    const msg = prepBody?.message || prepBody?.error || prepBody?.errors?.[0]?.message || `HTTP ${prepRes.status}`;
    throw new Error(`prepare(${command}) failed: ${msg}`);
  }

  const execRes = await fetch(`${baseUrl}/api/commands/execute?app=taksal`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      command,
      commandVersion: 1,
      key,
      expectedVersion: prepBody.expectedVersion,
      idempotencyKey: randomBytes(16).toString('base64url'),
      input,
    }),
  });
  const execBody = await execRes.json().catch(() => ({}));
  if (!execRes.ok || (Array.isArray(execBody?.errors) && execBody.errors.length > 0)) {
    const msg = execBody?.message || execBody?.error || execBody?.errors?.[0]?.message || `HTTP ${execRes.status}`;
    throw new Error(`${command} refused: ${msg}`);
  }
  return execBody;
}

const WRITE_COMMANDS = new Set([
  'prompt',
  'steer',
  'rename',
  'attach-repo',
  'detach-repo',
  'pr',
  'sync-pr',
  'sync-github',
  'run-routine',
  'approve',
  'deny',
  'fork',
  'search',
  'revert',
  'merge',
  'run',
]);

if (cmd === 'help' || rawArgs.includes('--help') || rawArgs.includes('-h')) {
  console.log(`Taksal 0.0.1 CLI — Multi-agent coding IDE, GitHub PR Cockpit, Connectors & Routines

Read commands (SQLite):
  taksal status | approvals | workspaces | providers | plan | logs | comments | prs | connectors | routines [--json]
  taksal sessions [--search "<q>"] [--status running|awaiting_approval|idle] [--include-archived] [--json]
  taksal watch <sessionId> [sessionId2 ...] [--once] [--json]

Control commands (HTTP against --url / TAKSAL_URL, default http://127.0.0.1:4111):
  taksal prompt <sessionId> "<prompt>" [--json]
  taksal steer <sessionId> "<directive>" [--json]
  taksal rename <sessionId> "<new title>" [--role lead|coder|researcher|reviewer|cli_worker] [--json]
  taksal attach-repo <sessionId> <repositoryId> [--branch "..."] [--alias "..."] [--json]
  taksal detach-repo <sessionId> <workspaceId> [--json]
  taksal pr <workspaceId> --title "..." [--base main] [--draft] [--auto-commit] [--json]
  taksal sync-pr <workspaceId> [--no-import] [--json]
  taksal sync-github [repositoryId] [--json]
  taksal run-routine <routineId> [--json]
  taksal approve <approvalId> [--always] [--note "..."] [--json]
  taksal deny <approvalId> [--note "..."] [--json]
  taksal fork <sessionId> [--title "..."] [--worktree] [--branch "..."] [--mode plan|ask|auto] [--runtime ...] [--json]
  taksal search <workspaceId> "<query>" [--json]
  taksal revert <workspaceId> [filePath] [--json]
  taksal merge <workspaceId> [--target main] [--message "..."] [--json]
  taksal run <workspaceId> "<command>" [--json]`);
  process.exit(0);
}

if (WRITE_COMMANDS.has(cmd)) {
  try {
    if (cmd === 'prompt') {
      const id = requireInt(positionals[1], 'sessionId');
      const prompt = positionals.slice(2).join(' ').trim();
      if (!prompt) throw new Error('Usage: taksal prompt <sessionId> "<prompt>"');
      const res = await runCommand('sendPrompt', { id }, { prompt });
      print(res, (r) => console.log(r.result?.message ?? JSON.stringify(r.result)));
    } else if (cmd === 'steer') {
      const id = requireInt(positionals[1], 'sessionId');
      const directive = positionals.slice(2).join(' ').trim();
      if (!directive) throw new Error('Usage: taksal steer <sessionId> "<directive>"');
      const res = await runCommand('steerSession', { id }, { directive });
      print(res, (r) => console.log(r.result?.message ?? 'Steering directive queued.'));
    } else if (cmd === 'rename') {
      const id = requireInt(positionals[1], 'sessionId');
      const title = positionals.slice(2).join(' ').trim();
      const role = getFlagValue('--role');
      if (!title) throw new Error('Usage: taksal rename <sessionId> "<new title>" [--role reviewer]');
      const res = await runCommand('renameSession', { id }, { title, ...(role ? { agent_role: role } : {}) });
      print(res, (r) => console.log(r.result?.message ?? `Renamed session #${id}.`));
    } else if (cmd === 'attach-repo') {
      const id = requireInt(positionals[1], 'sessionId');
      const repoId = requireInt(positionals[2], 'repositoryId');
      const branch = getFlagValue('--branch');
      const alias = getFlagValue('--alias');
      const res = await runCommand(
        'attachWorkspaceToSession',
        { id },
        { repository_id: repoId, ...(branch ? { branch } : {}), ...(alias ? { alias } : {}), added_by: 'user' },
      );
      print(res, (r) => console.log(r.result?.message ?? `Attached repository #${repoId} to session #${id}.`));
    } else if (cmd === 'detach-repo') {
      const id = requireInt(positionals[1], 'sessionId');
      const workspaceId = requireInt(positionals[2], 'workspaceId');
      const res = await runCommand('detachWorkspaceFromSession', { id }, { workspace_id: workspaceId });
      print(res, (r) => console.log(r.result?.message ?? `Detached workspace #${workspaceId}.`));
    } else if (cmd === 'pr') {
      const id = requireInt(positionals[1], 'workspaceId');
      const title = getFlagValue('--title') ?? positionals.slice(2).join(' ').trim();
      if (!title) throw new Error('Usage: taksal pr <workspaceId> --title "..." [--base main] [--draft] [--auto-commit]');
      const base = getFlagValue('--base');
      const draft = rawArgs.includes('--draft');
      const autoCommit = rawArgs.includes('--auto-commit');
      const res = await runCommand(
        'createPullRequest',
        { id },
        { title, ...(base ? { base_branch: base } : {}), draft, auto_commit: autoCommit },
      );
      print(res, (r) => console.log(`${r.result?.message ?? 'PR opened.'}\n${r.result?.pr_url ?? ''}`.trim()));
    } else if (cmd === 'sync-pr') {
      const id = requireInt(positionals[1], 'workspaceId');
      const importComments = !rawArgs.includes('--no-import');
      const res = await runCommand('syncGithubPr', { id }, { import_comments: importComments });
      print(res.result ?? res, (out) => {
        console.log(out.message);
        for (const c of out.checks ?? []) {
          console.log(`  [${c.conclusion || c.state}] ${c.name}`);
        }
      });
    } else if (cmd === 'sync-github') {
      const repoId = positionals[1] ? requireInt(positionals[1], 'repositoryId') : 1;
      const res = await runCommand('syncGithubCockpit', { id: repoId }, {});
      print(res, (r) => console.log(r.result?.message ?? 'Synced GitHub PRs & notifications.'));
    } else if (cmd === 'run-routine') {
      const id = requireInt(positionals[1], 'routineId');
      const res = await runCommand('runRoutineNow', { id }, { trigger_source: 'manual' });
      print(res, (r) => console.log(r.result?.message ?? `Executed routine #${id}.`));
    } else if (cmd === 'approve') {
      const id = requireInt(positionals[1], 'approvalId');
      const always = rawArgs.includes('--always');
      const note = getFlagValue('--note') ?? (always ? 'Approved with always-allow via CLI' : 'Approved via CLI');
      const res = await runCommand('approveRequest', { id }, { decision_note: note, ...(always ? { always_allow: true } : {}) });
      print(res, (r) => console.log(r.result?.message ?? `Approved request #${id}.`));
    } else if (cmd === 'deny') {
      const id = requireInt(positionals[1], 'approvalId');
      const note = getFlagValue('--note') ?? 'Denied via CLI';
      const res = await runCommand('denyRequest', { id }, { decision_note: note });
      print(res, (r) => console.log(r.result?.message ?? `Denied request #${id}.`));
    } else if (cmd === 'fork') {
      const id = requireInt(positionals[1], 'sessionId');
      const title = getFlagValue('--title');
      const createWorktree = rawArgs.includes('--worktree');
      const branch = getFlagValue('--branch');
      const mode = getFlagValue('--mode');
      const runtime = getFlagValue('--runtime');
      const res = await runCommand(
        'forkSession',
        { id },
        {
          ...(title ? { title } : {}),
          ...(createWorktree ? { create_worktree: true } : {}),
          ...(branch ? { branch_name: branch } : {}),
          ...(mode ? { permission_mode: mode } : {}),
          ...(runtime ? { runtime_kind: runtime } : {}),
        },
      );
      print(res, (r) => console.log(r.result?.message ?? `Forked session #${r.result?.session_id}.`));
    } else if (cmd === 'search') {
      const id = requireInt(positionals[1], 'workspaceId');
      const query = positionals.slice(2).join(' ').trim();
      if (!query) throw new Error('Usage: taksal search <workspaceId> "<query>"');
      const res = await runCommand('searchWorktree', { id }, { query, max_hits: 50 });
      print(res.result ?? res, (out) => {
        console.log(`${out.total_matches} match(es) in ${out.root_mode} for "${out.query}":`);
        for (const h of out.hits ?? []) {
          console.log(`  ${h.path}:${h.line}  ${h.preview}`);
        }
      });
    } else if (cmd === 'revert') {
      const id = requireInt(positionals[1], 'workspaceId');
      const filePath = positionals[2];
      const res = await runCommand('revertWorktreeFile', { id }, filePath ? { file_path: filePath } : {});
      print(res, (r) => console.log(r.result?.message ?? 'Reverted changes.'));
    } else if (cmd === 'merge') {
      const id = requireInt(positionals[1], 'workspaceId');
      const target = getFlagValue('--target');
      const msg = getFlagValue('--message');
      const res = await runCommand(
        'mergeWorkspace',
        { id },
        { ...(target ? { target_branch: target } : {}), ...(msg ? { commit_message: msg } : {}) },
      );
      print(res, (r) => console.log(r.result?.message ?? `Merged workspace #${id}.`));
    } else if (cmd === 'run') {
      const id = requireInt(positionals[1], 'workspaceId');
      const commandText = positionals.slice(2).join(' ').trim();
      if (!commandText) throw new Error('Usage: taksal run <workspaceId> "<command>"');
      const res = await runCommand('runTerminalCommand', { id }, { command: commandText });
      print(res, (r) => console.log(r.result?.message ?? `Command completed (exit ${r.result?.exit_code ?? 0}).`));
    }
  } catch (err) {
    if (asJson) {
      console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    } else {
      console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    process.exitCode = 1;
  }
  process.exit();
}

const db = new DatabaseSync(dbPath, { readOnly: true });

try {
  if (cmd === 'status') {
    const pendingApprovals = db.prepare("SELECT COUNT(*) AS n FROM approval WHERE status = 'pending'").get();
    const activeWorkspaces = db.prepare("SELECT COUNT(*) AS n FROM workspace WHERE status != 'archived'").get();
    const openSessions = db.prepare("SELECT COUNT(*) AS n FROM session WHERE archived = 0 AND status NOT IN ('completed','failed','stopped')").get();
    const multiRepoSessions = db
      .prepare('SELECT COUNT(*) AS n FROM (SELECT session_id FROM session_workspace GROUP BY session_id HAVING COUNT(*) > 1)')
      .get();
    const readyProviders = db.prepare("SELECT COUNT(*) AS n FROM provider_account WHERE status = 'ready'").get();
    const tokens = db.prepare('SELECT COALESCE(SUM(tokens_used), 0) AS n FROM session').get();
    const summary = {
      db: dbPath,
      needsYouApprovals: Number(pendingApprovals?.n ?? 0),
      activeWorkspaces: Number(activeWorkspaces?.n ?? 0),
      openSessions: Number(openSessions?.n ?? 0),
      multiRepoSessions: Number(multiRepoSessions?.n ?? 0),
      readyProviders: Number(readyProviders?.n ?? 0),
      totalTokens: Number(tokens?.n ?? 0),
    };
    print(summary, (s) => {
      console.log('Taksal Control Plane');
      console.log(`  Needs You approvals : ${s.needsYouApprovals}`);
      console.log(`  Active workspaces   : ${s.activeWorkspaces}`);
      console.log(`  Open sessions       : ${s.openSessions}`);
      console.log(`  Multi-repo sessions : ${s.multiRepoSessions}`);
      console.log(`  Ready providers     : ${s.readyProviders}`);
      console.log(`  Total tokens        : ${s.totalTokens.toLocaleString()}`);
    });
  } else if (cmd === 'watch') {
    const ids = positionals.slice(1).map((raw) => requireInt(raw, 'sessionId'));
    const readSnapshot = () => {
      const targetRows =
        ids.length > 0
          ? db
              .prepare(
                `SELECT s.id, s.parent_session_id, s.title, s.agent_role, s.status, s.tokens_used, w.branch
                 FROM session s JOIN workspace w ON w.id = s.workspace_id
                 WHERE s.id IN (${ids.map(() => '?').join(',')})`,
              )
              .all(...ids)
          : db
              .prepare(
                `SELECT s.id, s.parent_session_id, s.title, s.agent_role, s.status, s.tokens_used, w.branch
                 FROM session s JOIN workspace w ON w.id = s.workspace_id
                 WHERE s.archived = 0
                 ORDER BY CASE s.status WHEN 'running' THEN 0 WHEN 'awaiting_approval' THEN 1 ELSE 2 END, s.updated_at DESC
                 LIMIT 6`,
              )
              .all();

      return targetRows.map((row) => {
        const repos = db
          .prepare('SELECT alias FROM session_workspace WHERE session_id = ?')
          .all(row.id)
          .map((r) => r.alias);
        const lastMsg = db
          .prepare('SELECT role, content, created_at FROM message WHERE session_id = ? ORDER BY created_at DESC LIMIT 1')
          .get(row.id);
        const pending = db
          .prepare("SELECT COUNT(*) AS n FROM approval WHERE session_id = ? AND status = 'pending'")
          .get(row.id);
        return {
          ...row,
          repos,
          pendingApprovals: Number(pending?.n ?? 0),
          lastMessage: lastMsg ? `${lastMsg.role}: ${String(lastMsg.content).replace(/\s+/g, ' ').slice(0, 120)}` : null,
        };
      });
    };

    const snap = readSnapshot();
    print(snap, (list) => {
      if (!list.length) return console.log('No sessions to watch.');
      for (const s of list) {
        const repoStr = s.repos.length > 0 ? s.repos.join(' + ') : s.branch;
        console.log(`#${s.id} [${s.status}] ${s.title} (${s.agent_role} · ${repoStr} · pending=${s.pendingApprovals})`);
        if (s.lastMessage) console.log(`    ${s.lastMessage}`);
      }
    });
  } else if (cmd === 'approvals') {
    const rows = db
      .prepare(
        `SELECT a.id, a.tool_name, a.risk_level, a.status, a.command_preview, s.title AS session_title, w.branch
         FROM approval a
         JOIN session s ON s.id = a.session_id
         JOIN workspace w ON w.id = a.workspace_id
         ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.created_at DESC
         LIMIT 50`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No approval requests.');
      for (const r of list) {
        console.log(`#${r.id} [${r.status}/${r.risk_level}] ${r.tool_name} (${r.branch} · ${r.session_title})`);
      }
    });
  } else if (cmd === 'sessions') {
    const search = (getFlagValue('--search') ?? '').trim().toLowerCase();
    const statusFilter = getFlagValue('--status');
    const includeArchived = rawArgs.includes('--include-archived');
    let rows = db
      .prepare(
        `SELECT s.id, s.parent_session_id, s.title, s.agent_role, s.runtime_kind, s.permission_mode, s.status, s.pinned, s.archived, s.race_group, s.tokens_used, w.branch,
                (SELECT GROUP_CONCAT(sw.alias, ', ') FROM session_workspace sw WHERE sw.session_id = s.id) AS repos
         FROM session s
         JOIN workspace w ON w.id = s.workspace_id
         ORDER BY s.pinned DESC, s.updated_at DESC
         LIMIT 100`,
      )
      .all();

    rows = rows.filter((r) => {
      if (!includeArchived && r.archived) return false;
      if (statusFilter && r.status !== statusFilter) return false;
      if (search) {
        const hay = `${r.title} ${r.agent_role} ${r.branch} ${r.repos ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    print(rows, (list) => {
      if (!list.length) return console.log('No matching sessions.');
      for (const r of list) {
        const prefix = r.parent_session_id ? '  ↳ ' : '';
        const star = r.pinned ? '★ ' : '';
        const repos = r.repos ? ` [${r.repos}]` : '';
        console.log(`${prefix}${star}#${r.id} [${r.status}] ${r.title}${repos} (${r.agent_role}/${r.runtime_kind}/${r.permission_mode} · ${r.branch} · ${r.tokens_used} tok)`);
      }
    });
  } else if (cmd === 'workspaces') {
    const rows = db
      .prepare(
        `SELECT w.id, w.name, w.branch, w.status, w.files_changed, w.insertions, w.deletions, w.pr_url, r.slug AS repo
         FROM workspace w
         JOIN repository r ON r.id = w.repository_id
         ORDER BY w.created_at DESC
         LIMIT 50`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No workspaces.');
      for (const r of list) {
        const pr = r.pr_url ? ` · PR ${r.pr_url}` : '';
        console.log(`#${r.id} [${r.status}] ${r.repo}:${r.branch} — ${r.name} (${r.files_changed} files, +${r.insertions}/-${r.deletions})${pr}`);
      }
    });
  } else if (cmd === 'providers') {
    const rows = db
      .prepare(
        `SELECT id, name, provider, model_id, priority, status, requests_used, tokens_used
         FROM provider_account
         ORDER BY priority ASC`,
      )
      .all();
    print(rows, (list) => {
      for (const r of list) {
        console.log(`#${r.id} [P${r.priority} ${r.status}] ${r.name} (${r.provider}:${r.model_id}) — ${r.requests_used} req, ${r.tokens_used} tok`);
      }
    });
  } else if (cmd === 'plan') {
    const rows = db
      .prepare(
        `SELECT p.id, p.position, p.title, p.status, p.detail, s.title AS session_title
         FROM plan_step p
         JOIN session s ON s.id = p.session_id
         ORDER BY p.session_id ASC, p.position ASC
         LIMIT 50`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No plan steps.');
      for (const r of list) {
        console.log(`#${r.position} [${r.status}] ${r.title} (${r.session_title})`);
      }
    });
  } else if (cmd === 'logs') {
    const rows = db
      .prepare(
        `SELECT l.id, l.command, l.exit_code, l.created_at, w.branch
         FROM terminal_log l
         JOIN workspace w ON w.id = l.workspace_id
         ORDER BY l.created_at DESC
         LIMIT 30`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No terminal logs.');
      for (const r of list) {
        console.log(`#${r.id} [exit ${r.exit_code}] (${r.branch}) $ ${r.command}`);
      }
    });
  } else if (cmd === 'comments') {
    const rows = db
      .prepare(
        `SELECT c.id, c.file_path, c.line_number, c.status, c.body, w.branch
         FROM diff_comment c
         JOIN workspace w ON w.id = c.workspace_id
         ORDER BY c.created_at DESC
         LIMIT 50`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No diff comments.');
      for (const r of list) {
        console.log(`#${r.id} [${r.status}] ${r.branch} ${r.file_path}:${r.line_number} — ${r.body}`);
      }
    });
  } else if (cmd === 'prs') {
    const rows = db
      .prepare(
        `SELECT id, repo_slug, pr_number, direction, state, review_decision, ci_status, unresolved_comments, title, head_branch, base_branch
         FROM github_pr
         ORDER BY updated_at DESC
         LIMIT 50`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No tracked GitHub PRs.');
      for (const r of list) {
        console.log(`#${r.id} [${r.direction}/${r.state} · CI:${r.ci_status} · ${r.review_decision}] ${r.repo_slug}#${r.pr_number} — ${r.title}`);
      }
    });
  } else if (cmd === 'connectors') {
    const rows = db
      .prepare(
        `SELECT id, provider, name, status, credential_env, channel_or_project, notify_approvals, notify_routines, notify_prs, enabled
         FROM connector
         ORDER BY provider ASC`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No connectors configured.');
      for (const r of list) {
        console.log(`#${r.id} [${r.provider}/${r.status}] ${r.name} (env: ${r.credential_env}${r.channel_or_project ? ` · ${r.channel_or_project}` : ''})`);
      }
    });
  } else if (cmd === 'routines') {
    const rows = db
      .prepare(
        `SELECT id, name, kind, trigger_kind, cron_expr, permission_mode, token_budget, enabled, last_status
         FROM routine
         ORDER BY name ASC`,
      )
      .all();
    print(rows, (list) => {
      if (!list.length) return console.log('No routines configured.');
      for (const r of list) {
        console.log(`#${r.id} [${r.enabled ? r.last_status : 'paused'}] ${r.name} (${r.kind}/${r.trigger_kind} · budget=${r.token_budget})`);
      }
    });
  } else {
    console.error(`Unknown command "${cmd}". Run "taksal --help" for read and control subcommands.`);
    process.exitCode = 1;
  }
} finally {
  db.close();
}
