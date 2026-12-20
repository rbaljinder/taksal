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
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const taksalRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const pkgVersion = (() => {
  try {
    return JSON.parse(readFileSync(resolve(taksalRoot, 'package.json'), 'utf8')).version || '0.1.0';
  } catch {
    return '0.1.0';
  }
})();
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
  '--port',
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
  '--interval',
  '--state-dir',
  '--lines',
  '--trials',
  '--category',
  '--format',
  '--out',
  '--days',
  '--max-tasks',
  '--max-retries',
]);
const BOOL_FLAGS = new Set([
  '--json',
  '--demo',
  '--always',
  '--worktree',
  '--draft',
  '--auto-commit',
  '--no-import',
  '--include-archived',
  '--once',
  '--scheduler',
  '--dry-run',
  '--sync-github',
  '--no-notify',
  '--no-open',
  '--fail-on-high',
  '--save-baseline',
  '--gate',
  '--source',
  '--no-tests',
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

const KNOWN_SUBCOMMANDS = new Set([
  'start',
  'dev',
  'up',
  'daemon',
  'bootstrap',
  'scheduler',
  'doctor',
  'review',
  'eval',
  'workflows',
  'workflow',
  'memory',
  'personas',
  'export',
  'stats',
  'mcp',
  'mcp-config',
  'remote',
  'help',
  'status',
  'watch',
  'approvals',
  'sessions',
  'workspaces',
  'providers',
  'plan',
  'logs',
  'comments',
  'prs',
  'connectors',
  'routines',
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

// Default when invoked with no subcommand (or a repo path like `npx taksal /path/to/repo`): start Taksal!
let cmd = positionals[0] ?? 'start';
let launchDirArg = positionals[1];
if (positionals[0] && !KNOWN_SUBCOMMANDS.has(positionals[0]) && existsSync(resolve(process.cwd(), positionals[0]))) {
  cmd = 'start';
  launchDirArg = positionals[0];
}

const isLocalGitCheckout = existsSync(resolve(taksalRoot, '.git'));
const defaultDbPath = isLocalGitCheckout
  ? resolve(taksalRoot, 'taksal.db')
  : join(homedir(), '.taksal', 'taksal.db');
const dbPath = process.env.TAKSAL_DB
  ? resolve(process.cwd(), process.env.TAKSAL_DB)
  : defaultDbPath;
const port = getFlagValue('--port') ?? process.env.PORT ?? '4111';
const baseUrl = (getFlagValue('--url') ?? process.env.TAKSAL_URL ?? `http://127.0.0.1:${port}`).replace(/\/+$/, '');

function hasPrebuiltDist() {
  return (
    existsSync(resolve(taksalRoot, 'dist', 'mistri-build.json')) &&
    existsSync(resolve(taksalRoot, 'dist', 'app.json')) &&
    existsSync(resolve(taksalRoot, 'dist', 'server', 'commands.mjs'))
  );
}

function resolveMistriBin() {
  const binName = process.platform === 'win32' ? 'mistri.cmd' : 'mistri';
  const candidates = [
    resolve(taksalRoot, 'node_modules', '.bin', binName),
    resolve(taksalRoot, '..', '.bin', binName),
    resolve(taksalRoot, '..', '..', '.bin', binName),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  try {
    const req = createRequire(import.meta.url);
    const pkgPath = req.resolve('@mistriwork/mistri/package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    const relBin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.mistri;
    if (relBin) {
      const resolvedBin = resolve(dirname(pkgPath), relBin);
      if (existsSync(resolvedBin)) return resolvedBin;
    }
  } catch {
    // fall through to PATH
  }
  return 'mistri';
}

function resolveMistriConfigPath() {
  const repoDefaultDb = resolve(taksalRoot, 'taksal.db');
  if (dbPath === repoDefaultDb) {
    return resolve(taksalRoot, 'mistri.json');
  }
  const dbDir = dirname(dbPath);
  mkdirSync(dbDir, { recursive: true });
  const runtimeConfigPath = join(dbDir, '.taksal-mistri.json');
  const cfg = {
    app: { dir: taksalRoot },
    connections: [
      {
        name: 'taksal',
        url: dbPath,
        writable: true,
        migrations: {
          dir: resolve(taksalRoot, 'db', 'migrations'),
        },
      },
    ],
  };
  writeFileSync(runtimeConfigPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return runtimeConfigPath;
}

function dbHasSchema(filePath) {
  if (!existsSync(filePath)) return false;
  try {
    const checkDb = new DatabaseSync(filePath, { readOnly: true });
    try {
      const row = checkDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='repository'").get();
      return Boolean(row);
    } finally {
      checkDb.close();
    }
  } catch {
    return false;
  }
}

function tryGit(dir, args) {
  try {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function parseGithubRemoteSlug(remoteUrl) {
  if (!remoteUrl) return null;
  const match = remoteUrl.trim().match(/github\.com[:/]([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i);
  return match?.[1] ?? null;
}

function bootstrapFirstRun({ targetDir, demo }) {
  const resolvedTarget = resolve(process.cwd(), targetDir || '.');
  const effectiveTarget =
    existsSync(resolvedTarget) && statSync(resolvedTarget).isDirectory() ? resolvedTarget : process.cwd();

  mkdirSync(dirname(dbPath), { recursive: true });

  // Older CLI builds could initialize V1 without a Mistri migration history.
  const fresh = !dbHasSchema(dbPath);
  let needsUpgrade = false;
  let managed = false;
  if (!fresh) {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      needsUpgrade = !db.prepare("SELECT 1 FROM pragma_table_info('github_pr') WHERE name = 'head_sha'").get();
      managed = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = '__mistri_schema_history'").get());
    } finally {
      db.close();
    }
  }
  if (fresh || (needsUpgrade && managed)) {
    const mistriBin = resolveMistriBin();
    const configPath = resolveMistriConfigPath();
    const usePrebuilt = hasPrebuiltDist() && !rawArgs.includes('--source');
    const prebuiltJobsPath = resolve(taksalRoot, 'dist', 'server', 'jobs.mjs');
    const migrateAppArgs = usePrebuilt
      ? [
          '--app',
          resolve(taksalRoot, 'dist'),
          ...(existsSync(prebuiltJobsPath) ? ['--jobs', prebuiltJobsPath] : []),
        ]
      : ['--app', '.'];
    if (!asJson) console.log('Taksal: applying SQLite migrations...');
    try {
      execFileSync(mistriBin, ['migrate', 'up', '--config', configPath, ...migrateAppArgs, '--no-check'], {
        cwd: taksalRoot,
        env: { ...process.env, TAKSAL_DB: dbPath },
        stdio: asJson ? 'ignore' : 'inherit',
      });
    } catch (error) {
      // Never bypass failed migrations on a managed or partially initialized database.
      if (!fresh || dbHasSchema(dbPath)) throw error;
      const db = new DatabaseSync(dbPath);
      try {
        db.exec(readFileSync(resolve(taksalRoot, 'db/schema.sql'), 'utf8'));
      } finally {
        db.close();
      }
    }
  } else if (needsUpgrade) {
    const db = new DatabaseSync(dbPath);
    try {
      db.exec(readFileSync(resolve(taksalRoot, 'db/migrations/V2__github_pr_head.sql'), 'utf8'));
    } finally {
      db.close();
    }
  }

  // 2. If --demo is passed, load the full showcase dataset cleanly.
  if (demo) {
    if (!asJson) console.log('Taksal: seeding sample multi-repo showcase (--demo)...');
    execFileSync(process.execPath, [resolve(taksalRoot, 'scripts/seed-domain.mjs')], {
      cwd: taksalRoot,
      env: { ...process.env, TAKSAL_DB: dbPath },
      stdio: asJson ? 'ignore' : 'inherit',
    });
    return { mode: 'demo', dbPath, repoPath: effectiveTarget };
  }

  // 3. Otherwise, ensure provider pool + GitHub connector + current working directory's Git repo are ready.
  const bootDb = new DatabaseSync(dbPath);
  try {
    const nowIso = new Date().toISOString();

    const providerCount = Number(bootDb.prepare('SELECT COUNT(*) AS n FROM provider_account').get()?.n ?? 0);
    if (providerCount === 0) {
      const insProv = bootDb.prepare(`
        INSERT INTO provider_account (name, provider, model_id, base_url, api_key_env, priority, tier, status, cooldown_until, requests_used, tokens_used)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0)
      `);
      insProv.run('Claude Sonnet 4.6', 'anthropic', 'claude-sonnet-4-6', null, 'ANTHROPIC_API_KEY', 1, 'flagship', 'ready');
      insProv.run('Gemini 2.5 Pro', 'google', 'gemini-2.5-pro', null, 'GEMINI_API_KEY', 2, 'balanced', 'ready');
      insProv.run('Gemini 2.5 Flash', 'google', 'gemini-2.5-flash', null, 'GEMINI_API_KEY', 3, 'fast', 'ready');
      insProv.run('GPT-5 Codex', 'openai', 'gpt-5', 'https://api.openai.com/v1', 'OPENAI_API_KEY', 4, 'flagship', 'ready');
      insProv.run('Claude Code (ACP v1)', 'acp_claude', 'claude-code-acp', null, 'ANTHROPIC_API_KEY', 5, 'flagship', 'ready');
      insProv.run('OpenAI Codex (ACP v1)', 'acp_codex', 'codex-acp', null, 'OPENAI_API_KEY', 6, 'flagship', 'ready');
      insProv.run('Gemini CLI (ACP v1)', 'acp_gemini', 'gemini-acp', null, 'GEMINI_API_KEY', 7, 'balanced', 'ready');
    }

    // Fast-path warm boots: check SQLite before spawning git subprocesses!
    const realTarget = realpathSync(effectiveTarget);
    let repoRow = bootDb
      .prepare('SELECT id, name, slug, default_branch, local_path FROM repository WHERE local_path = ? LIMIT 1')
      .get(realTarget);
    let gitTop = repoRow?.local_path ?? realTarget;
    let headBranch = repoRow?.default_branch ?? '';
    let ghSlug = null;

    if (!repoRow) {
      const checkoutRoot = tryGit(effectiveTarget, ['rev-parse', '--show-toplevel']);
      gitTop = realpathSync(checkoutRoot || effectiveTarget);
      repoRow = bootDb
        .prepare('SELECT id, name, slug, default_branch, local_path FROM repository WHERE local_path = ? LIMIT 1')
        .get(gitTop);
      if (repoRow) {
        headBranch = repoRow.default_branch ?? '';
      } else {
        const remoteUrl = tryGit(gitTop, ['remote', 'get-url', 'origin']) || null;
        headBranch = checkoutRoot ? tryGit(gitTop, ['symbolic-ref', '--short', 'HEAD']) || 'HEAD' : '';
        ghSlug = parseGithubRemoteSlug(remoteUrl);
        const folderName = basename(gitTop) || 'workspace';
        const baseSlug = ghSlug || folderName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
        let repoSlug = baseSlug;
        const taken = bootDb.prepare('SELECT id FROM repository WHERE slug = ?');
        for (let i = 2; taken.get(repoSlug); i++) repoSlug = `${baseSlug}-${i}`;
        const insRepo = bootDb.prepare(`
          INSERT INTO repository (name, slug, local_path, default_branch, setup_script, remote_url, active, watched)
          VALUES (?, ?, ?, ?, NULL, ?, 1, 1)
        `);
        const repoId = Number(insRepo.run(folderName, repoSlug, gitTop, headBranch, remoteUrl).lastInsertRowid);
        repoRow = { id: repoId, name: folderName, slug: repoSlug, default_branch: headBranch, local_path: gitTop };
      }
    }

    const pickInitialProvider = () => {
      const homeDir = homedir();
      const byProvider = (prov) =>
        bootDb.prepare('SELECT id, provider, model_id FROM provider_account WHERE provider = ? ORDER BY priority ASC LIMIT 1').get(prov);
      if (process.env.ANTHROPIC_API_KEY?.trim()) return { row: byProvider('anthropic'), runtime: 'native' };
      if (process.env.OPENAI_API_KEY?.trim()) return { row: byProvider('openai'), runtime: 'native' };
      if (process.env.GEMINI_API_KEY?.trim()) return { row: byProvider('google'), runtime: 'native' };
      const claudeCfg = process.env.CLAUDE_CONFIG_DIR?.trim() || join(homeDir, '.claude');
      if (
        process.env.ANTHROPIC_AUTH_TOKEN?.trim() ||
        process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim() ||
        existsSync(join(claudeCfg, '.credentials.json')) ||
        existsSync(join(homeDir, '.claude.json'))
      ) {
        return { row: byProvider('acp_claude'), runtime: 'acp_claude' };
      }
      const codexHome = process.env.CODEX_HOME?.trim() || join(homeDir, '.codex');
      if (existsSync(join(codexHome, 'auth.json'))) {
        return { row: byProvider('acp_codex'), runtime: 'acp_codex' };
      }
      if (
        existsSync(join(homeDir, '.gemini', 'oauth_creds.json')) ||
        existsSync(join(homeDir, '.gemini', 'google_accounts.json'))
      ) {
        return { row: byProvider('acp_gemini'), runtime: 'acp_gemini' };
      }
      const fallback = bootDb.prepare('SELECT id, provider, model_id FROM provider_account ORDER BY priority ASC LIMIT 1').get();
      return { row: fallback, runtime: 'native' };
    };
    const connCount = Number(bootDb.prepare('SELECT COUNT(*) AS n FROM connector').get()?.n ?? 0);
    if (connCount === 0) {
      bootDb
        .prepare(`
          INSERT INTO connector (provider, name, base_url, credential_env, channel_or_project, status, notify_approvals, notify_routines, notify_prs, enabled, last_sync_at, created_at)
          VALUES ('github', 'GitHub Cockpit (gh CLI)', 'https://api.github.com', 'GITHUB_TOKEN', ?, 'configured', 0, 0, 1, 1, NULL, ?)
        `)
        .run(ghSlug || repoRow.slug, nowIso);
    }

    const wsCount = Number(bootDb.prepare('SELECT COUNT(*) AS n FROM workspace WHERE repository_id = ?').get(repoRow.id)?.n ?? 0);
    if (wsCount === 0) {
      const initialPick = pickInitialProvider();
      const primaryProviderId = Number(initialPick.row?.id ?? 1);
      const primaryRuntime = initialPick.runtime;
      const primaryModelOverride = String(initialPick.row?.model_id ?? 'claude-sonnet-4-6');
      const wsBranch = headBranch || 'local';
      let uniqueBranch = wsBranch;
      const taken = bootDb.prepare('SELECT id FROM workspace WHERE branch = ?');
      for (let i = 2; taken.get(uniqueBranch); i++) uniqueBranch = `${wsBranch}-${i}`;
      const wsId = Number(
        bootDb
          .prepare(`
            INSERT INTO workspace (repository_id, name, branch, base_branch, worktree_path, status, files_changed, insertions, deletions, diff_summary, pr_url, is_race_winner, created_at)
            VALUES (?, ?, ?, ?, ?, 'ready', 0, 0, 0, ?, NULL, 0, ?)
          `)
          .run(repoRow.id, `${repoRow.name} (${headBranch || 'Local folder'})`, uniqueBranch, headBranch, gitTop, `Ready on ${repoRow.slug} (${headBranch || 'Local folder'})`, nowIso)
          .lastInsertRowid,
      );
      const sessId = Number(
        bootDb
          .prepare(`
            INSERT INTO session (workspace_id, parent_session_id, title, agent_role, runtime_kind, permission_mode, provider_account_id, model_override, status, token_budget, auto_compact_pct, pinned, archived, full_access, created_at, updated_at)
            VALUES (?, NULL, ?, 'lead', ?, 'ask', ?, ?, 'idle', 250000, 70, 0, 0, 0, ?, ?)
          `)
          .run(wsId, `Work on ${repoRow.name}`, primaryRuntime, primaryProviderId, primaryModelOverride, nowIso, nowIso)
          .lastInsertRowid,
      );
      bootDb
        .prepare(`
          INSERT INTO session_workspace (session_id, workspace_id, role, alias, added_by, created_at)
          VALUES (?, ?, 'primary', ?, 'auto', ?)
        `)
        .run(sessId, wsId, repoRow.name, nowIso);
    }

    return { mode: 'workspace', dbPath, repoPath: gitTop, repoSlug: repoRow.slug, branch: headBranch };
  } finally {
    bootDb.close();
  }
}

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
  'ask',
  'handoff',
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
  console.log(`Taksal ${pkgVersion} CLI — Zero-config Multi-Agent Coding IDE, GitHub PR Cockpit, Connectors & Self-MCP

Launch & MCP commands (auto-migrates & registers your current repo automatically):
  taksal [dir] [--port 4111] [--demo] [--scheduler] [--sync-github]  Auto-bootstrap & launch Taksal IDE
  taksal dev [dir] [--port 4111] [--demo] [--scheduler]              Auto-bootstrap & launch in Mistri dev watch mode
  taksal daemon start|status|logs|stop [--port 4111] [--json]        Manage detached background Taksal daemon
  taksal bootstrap [dir] [--demo] [--json]                           Auto-migrate & register repo without starting server
  taksal scheduler [--once] [--dry-run] [--sync-github] [--interval 60] [--json]  Run routine & GitHub sync scheduler
  taksal mcp [--url http://127.0.0.1:4111]                           Run stdio MCP server bridging Claude/Cursor/Codex/Gemini
  taksal mcp-config [--url ...]                                      Print ready-to-paste .mcp.json and \`claude mcp add\` snippet

Intelligence, Sandboxes, Mesh, Spec & Autonomous Factory commands:
  taksal doctor | deploy-verify [--json]                             Probe API keys, ACP CLIs, toolchain & deploy contract
  taksal index [build|query "<q>"|symbol "<name>"] [--json]          Hybrid BM25 + import-graph semantic codebase index
  taksal lsp [status|rename <old> <new> [--apply]] [--json]          Stdio LSP server probe & word-boundary-safe cross-file rename
  taksal sandbox [probe|run "<cmd>" [--dry-run]] [--json]            Hardened ephemeral Docker worktree sandbox
  taksal runner [list|add|remove|probe] [--json]                     Remote SSH / VM execution runners (.taksal/runners.json)
  taksal hooks [list|install <preset>|test <event>] [--json]         Programmable lifecycle hooks (.taksal/hooks.json)
  taksal import [scan|rules] [--json]                                Import .cursor/rules, CLAUDE.md & local CLI sessions
  taksal mesh [snapshot|leases|mailbox|queue|merge] [--json]         Multi-agent hotspot leases, mailbox & merge queue
  taksal spec [show|init|contract|check] [--json]                    Living shared spec (.taksal/spec.md)
  taksal autofix [plan|list] [--pr <n>] [--json]                     Bugbot PR review-comment auto-fix planner
  taksal worklist [list|add|run] [--json]                            Autonomous task worklist (.taksal/worklist.json)
  taksal review [dir] [--fail-on-high] [--json]                      Run grounded Pre-PR diff review on local Git changes
  taksal eval [dir] [--trials 1] [--save-baseline] [--gate] [--json] Run Mistri pass@k eval suite & baseline regression gate
  taksal workflows | workflow run <id> [--dry-run] [--json]          List or execute multi-agent Task DAG workflows
  taksal memory | export <id> [--format html|md] | stats [--json]    Repo memory, HTML replay export & spend telemetry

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

if (cmd === 'doctor') {
  const { runEnvironmentDoctor } = await import(new URL('../server/doctor.ts', import.meta.url).href);
  const report = await runEnvironmentDoctor();
  const wantFix = process.argv.includes('--fix');
  const dryRun = process.argv.includes('--dry-run');
  let fixReport = null;
  if (wantFix) {
    const { runDoctorAutoRemediation } = await import(new URL('../server/doctorFix.ts', import.meta.url).href);
    fixReport = runDoctorAutoRemediation(process.cwd(), { dryRun });
  }
  if (asJson) {
    console.log(JSON.stringify(fixReport ? { ...report, autoFix: fixReport } : report, null, 2));
  } else {
    console.log(`Taksal Environment Doctor: ${report.readyCount}/${report.totalCount} ready · Live AI: ${report.canRunLiveAi ? 'yes' : 'offline fallback'}`);
    for (const item of report.items) {
      const icon = item.status === 'ready' ? '✓' : item.status === 'warning' ? '!' : '✕';
      console.log(`  ${icon} [${item.category}] ${item.name ?? item.label}: ${item.detail}`);
    }
    if (report.deployReadiness) {
      console.log(`Deploy Readiness (Mistri 1.16.0): ${report.deployReadiness.readyCount}/${report.deployReadiness.totalCount} ready`);
      for (const chk of report.deployReadiness.checks) {
        console.log(`  ${chk.ok ? '✓' : '!'} ${chk.label}: ${chk.detail}`);
      }
    }
    if (fixReport) {
      console.log(`\n${fixReport.summary}`);
      for (const st of fixReport.steps) {
        const icon = st.status === 'fixed' ? '✓' : st.status === 'ok' ? '·' : st.status === 'skipped' ? '○' : '!';
        console.log(`  ${icon} [${st.status}] ${st.label}: ${st.detail}`);
      }
    }
  }
  process.exit(0);
}

if (cmd === 'deploy-verify') {
  const verifyUrl = getFlagValue('--url');
  const cliArgs = ['mistri', 'deploy', 'verify', ...(verifyUrl ? ['--url', verifyUrl] : ['--local']), ...(asJson ? ['--json'] : [])];
  const child = spawnSync('npx', cliArgs, {
    cwd: appDir,
    stdio: 'inherit',
    env: process.env,
  });
  process.exit(child.status ?? 0);
}

if (cmd === 'worklist') {
  const sub = (positionals[1] || 'list').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { loadWorklistTasks, enqueueWorklistTask, buildWorklistDigestMarkdown } = await import(
    new URL('../server/worklist.ts', import.meta.url).href
  );
  if (sub === 'add') {
    const prompt = positionals.slice(2).join(' ').trim();
    if (!prompt) {
      console.error('Usage: taksal worklist add "<prompt>" [--title "..."] [--branch "..."] [--json]');
      process.exit(2);
    }
    const res = enqueueWorklistTask(repoDir, {
      title: getFlagValue('--title') || prompt.slice(0, 64),
      prompt,
      branch: getFlagValue('--branch') || undefined,
      source: 'manual',
    });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else console.log(`Queued task ${res.created.id}: "${res.created.title}" (${res.all.length} total)`);
    process.exit(0);
  }
  if (sub === 'run') {
    const { runAutonomousWorklistBatch } = await import(new URL('../server/worklistRunner.ts', import.meta.url).href);
    const maxTasks = Math.max(1, Math.min(20, Number(getFlagValue('--max-tasks') ?? 3) || 3));
    const maxRetries = Math.max(0, Math.min(3, Number(getFlagValue('--max-retries') ?? 1) || 1));
    const autoRunTests = !rawArgs.includes('--no-tests');
    const report = await runAutonomousWorklistBatch(repoDir, basename(repoDir), {
      maxTasks,
      autoRunTests,
      maxTestRetries: maxRetries,
    });
    if (asJson) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(report.message);
      for (const o of report.outcomes) {
        console.log(`  [${o.status}] ${o.title} (${o.branch ?? '—'}) — ${o.summary}`);
      }
    }
    process.exit(report.failedCount > 0 ? 1 : 0);
  }
  const tasks = loadWorklistTasks(repoDir);
  const digest = buildWorklistDigestMarkdown(basename(repoDir), tasks);
  if (asJson) console.log(JSON.stringify({ tasks, digest }, null, 2));
  else if (tasks.length === 0) console.log('No tasks in .taksal/worklist.json. Add one with: taksal worklist add "<prompt>"');
  else {
    for (const t of tasks) {
      console.log(`[${t.status}] ${t.id} ${t.title}${t.branch ? ` (${t.branch})` : ''}`);
    }
  }
  process.exit(0);
}

if (cmd === 'hooks') {
  const sub = (positionals[1] || 'list').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { HOOK_PRESETS, loadRepoHooksConfig, runRepoLifecycleHooks, saveRepoHooksConfig } = await import(
    new URL('../server/hooks.ts', import.meta.url).href
  );
  if (sub === 'install') {
    const presetId = (positionals[2] || '').trim();
    const preset = HOOK_PRESETS.find((p) => p.id === presetId);
    if (!preset) {
      console.error(`Unknown preset "${presetId}". Available: ${HOOK_PRESETS.map((p) => p.id).join(', ')}`);
      process.exit(2);
    }
    const cur = loadRepoHooksConfig(repoDir).config;
    const saved = saveRepoHooksConfig(repoDir, [...cur.hooks.filter((h) => h.id !== preset.entry.id), preset.entry]);
    if (asJson) console.log(JSON.stringify({ ok: true, preset: preset.id, hooks: saved.hooks }, null, 2));
    else console.log(`Installed hook preset "${preset.title}" into .taksal/hooks.json (${saved.hooks.length} total).`);
    process.exit(0);
  }
  if (sub === 'test') {
    const event = getFlagValue('--event') || 'PreToolUse';
    const toolName = getFlagValue('--tool') || 'write_file';
    const samplePath = getFlagValue('--path') || 'package-lock.json';
    const out = await runRepoLifecycleHooks(repoDir, {
      event,
      worktreePath: repoDir,
      toolName,
      toolInput: { path: samplePath },
      dryRun: true,
    });
    if (asJson) console.log(JSON.stringify(out, null, 2));
    else console.log(`Lifecycle hook dry-run (${event}/${toolName}) -> decision=${out.decision}${out.reason ? ` · ${out.reason}` : ''}`);
    process.exit(0);
  }
  const loaded = loadRepoHooksConfig(repoDir);
  if (asJson) console.log(JSON.stringify({ ...loaded, presets: HOOK_PRESETS.map((p) => ({ id: p.id, title: p.title, event: p.entry.event })) }, null, 2));
  else if (loaded.config.hooks.length === 0) {
    console.log(`No hooks in .taksal/hooks.json. Install a preset with: taksal hooks install <${HOOK_PRESETS.map((p) => p.id).join('|')}>`);
  } else {
    for (const h of loaded.config.hooks) {
      console.log(`[${h.event}] ${h.id} (match: ${h.matcher ?? '*'}) — ${h.description ?? h.command.slice(0, 80)}`);
    }
  }
  process.exit(0);
}

if (cmd === 'import') {
  const sub = (positionals[1] || 'scan').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { discoverExternalRepoRules, discoverLocalCliSessions, importExternalRepoRules } = await import(
    new URL('../server/onboardingImport.ts', import.meta.url).href
  );
  if (sub === 'rules') {
    const target = getFlagValue('--target') || 'both';
    const res = importExternalRepoRules(repoDir, { target });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else console.log(`Imported ${res.importedCount} external rule file(s) into Taksal ${res.target}: ${res.importedPaths.join(', ') || 'none'}`);
    process.exit(0);
  }
  const rules = discoverExternalRepoRules(repoDir);
  const sessions = discoverLocalCliSessions({ limit: 12 });
  if (asJson) console.log(JSON.stringify({ rules, sessions }, null, 2));
  else {
    console.log(`Discovered ${rules.length} external rule file(s) and ${sessions.length} local CLI session(s).`);
    for (const r of rules) console.log(`  [rule:${r.source}] ${r.relativePath}`);
    for (const s of sessions) console.log(`  [${s.tool}] ${s.title} (${s.messageCount} msgs)`);
  }
  process.exit(0);
}

if (cmd === 'mesh') {
  const sub = (positionals[1] || 'status').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { listActiveFileLeases, listMergeQueue, readAgentMailbox, runSequentialMergeQueue } = await import(
    new URL('../server/agentMesh.ts', import.meta.url).href
  );
  if (sub === 'probe' || sub === 'merge-run') {
    const dryRun = sub === 'probe' || rawArgs.includes('--dry-run');
    const out = await runSequentialMergeQueue(repoDir, { dryRun });
    if (asJson) console.log(JSON.stringify(out, null, 2));
    else console.log(out.message);
    process.exit(out.conflictCount > 0 ? 1 : 0);
  }
  const leases = listActiveFileLeases(repoDir);
  const mailbox = readAgentMailbox(repoDir, { limit: 20 });
  const mergeQueue = listMergeQueue(repoDir);
  if (asJson) console.log(JSON.stringify({ leases, mailbox, mergeQueue }, null, 2));
  else {
    console.log(`Taksal Agent Mesh (${basename(repoDir)}): ${leases.length} active lease(s), ${mailbox.length} mailbox msg(s), ${mergeQueue.length} queued merge(s)`);
    for (const l of leases) console.log(`  [lease] ${l.filePath} -> #${l.sessionId} (${l.branch})`);
    for (const m of mailbox.slice(0, 6)) console.log(`  [mail:${m.kind}] ${m.fromLabel} -> ${m.toSessionId}: ${m.subject}`);
    for (const q of mergeQueue) console.log(`  [merge:${q.status}] ${q.branch} -> ${q.baseBranch}`);
  }
  process.exit(0);
}

if (cmd === 'index') {
  const sub = (positionals[1] || 'stats').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { buildOrRefreshCodeIndex, resolveSymbolDefinition, searchCodebaseSemantic } = await import(
    new URL('../server/codeIndex.ts', import.meta.url).href
  );
  if (sub === 'search') {
    const query = positionals.slice(2).join(' ').trim();
    if (!query) {
      console.error('Usage: taksal index search "<conceptual query>" [--limit 10] [--json]');
      process.exit(2);
    }
    const limit = Math.max(1, Math.min(30, Number(getFlagValue('--limit') ?? 10) || 10));
    const out = searchCodebaseSemantic(repoDir, query, { limit });
    if (asJson) console.log(JSON.stringify(out, null, 2));
    else {
      console.log(`Semantic search "${query}" -> ${out.results.length} file(s) (${out.stats.filesIndexed} indexed, ${out.stats.durationMs}ms)`);
      for (const r of out.results) {
        console.log(`  [${r.score.toFixed(2)}] ${r.path}:${r.line} (importedBy=${r.importedBy.length}) — ${r.snippet}`);
      }
    }
    process.exit(0);
  }
  if (sub === 'def' || sub === 'definition') {
    const symbolName = (positionals[2] || '').trim();
    if (!symbolName) {
      console.error('Usage: taksal index def <SymbolName> [--from <file>] [--json]');
      process.exit(2);
    }
    const fromFile = getFlagValue('--from') || undefined;
    const out = resolveSymbolDefinition(repoDir, symbolName, fromFile);
    if (asJson) console.log(JSON.stringify(out, null, 2));
    else if (out.definitions.length === 0) {
      console.log(`No symbol definitions found for "${symbolName}".`);
    } else {
      for (const d of out.definitions) {
        console.log(`  [${d.priority}] ${d.kind} ${d.name} @ ${d.path}:${d.line} (importedBy=${d.importedBy.length})`);
        console.log(`    ${d.signature}`);
        if (d.doc) console.log(`    // ${d.doc}`);
      }
    }
    process.exit(0);
  }
  const built = buildOrRefreshCodeIndex(repoDir);
  if (asJson) console.log(JSON.stringify(built.stats, null, 2));
  else {
    console.log(
      `Taksal Code Index (${basename(repoDir)}): ${built.stats.filesIndexed} files, ${built.stats.totalSymbols} symbols, ${built.stats.totalEdges} import edges (${built.stats.cachedHits} cached, ${built.stats.reparsed} reparsed in ${built.stats.durationMs}ms)`,
    );
  }
  process.exit(0);
}

if (cmd === 'sandbox') {
  const sub = (positionals[1] || 'probe').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { probeDockerSandbox, runInDockerSandbox } = await import(
    new URL('../server/dockerSandbox.ts', import.meta.url).href
  );
  const { probeOsSandbox, runInOsSandbox } = await import(
    new URL('../server/osSandbox.ts', import.meta.url).href
  );
  if (sub === 'run') {
    const command = positionals.slice(2).join(' ').trim();
    if (!command) {
      console.error('Usage: taksal sandbox run "<command>" [--engine docker|os] [--image node:22-alpine] [--network none|bridge|host] [--dry-run] [--json]');
      process.exit(2);
    }
    const engine = (getFlagValue('--engine') || 'docker').toLowerCase();
    const dryRun = rawArgs.includes('--dry-run');
    if (engine === 'os') {
      const network = getFlagValue('--network') === 'host' ? 'host' : 'none';
      const res = await runInOsSandbox({
        worktreePath: repoDir,
        command,
        networkMode: network,
        dryRun,
      });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else {
        if (res.stdout) console.log(res.stdout);
        if (res.stderr) console.error(res.stderr);
      }
      process.exit(res.ok ? 0 : res.exitCode || 1);
    }
    const image = getFlagValue('--image') || undefined;
    const network = getFlagValue('--network') === 'bridge' ? 'bridge' : 'none';
    const res = await runInDockerSandbox({
      worktreePath: repoDir,
      command,
      image,
      networkMode: network,
      dryRun,
    });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else {
      if (res.stdout) console.log(res.stdout);
      if (res.stderr) console.error(res.stderr);
    }
    process.exit(res.ok ? 0 : res.exitCode || 1);
  }
  const dockerProbe = probeDockerSandbox();
  const osProbe = probeOsSandbox();
  if (asJson) console.log(JSON.stringify({ ...dockerProbe, osSandbox: osProbe }, null, 2));
  else {
    console.log(`Docker sandbox: installed=${dockerProbe.dockerInstalled} daemon=${dockerProbe.daemonReachable} (${dockerProbe.note})`);
    console.log(`Native OS sandbox: engine=${osProbe.engine} available=${osProbe.available} (${osProbe.note})`);
  }
  process.exit(0);
}

if (cmd === 'lsp') {
  const sub = (positionals[1] || 'status').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { computeSafeSymbolRenamePreview, detectInstalledLspServers } = await import(
    new URL('../server/lspClient.ts', import.meta.url).href
  );
  if (sub === 'rename') {
    const oldName = (positionals[2] || '').trim();
    const newName = (positionals[3] || '').trim();
    if (!oldName || !newName) {
      console.error('Usage: taksal lsp rename <OldSymbol> <NewSymbol> [--apply] [--json]');
      process.exit(2);
    }
    const apply = rawArgs.includes('--apply');
    const res = computeSafeSymbolRenamePreview(repoDir, oldName, newName, { apply });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else {
      console.log(
        `${res.applied ? 'Applied' : 'Preview'} rename ${res.oldName} -> ${res.newName}: ${res.totalOccurrences} hit(s) in ${res.filesAffected} file(s)`,
      );
      for (const h of res.hunks.slice(0, 12)) {
        console.log(`  ${h.path}:${h.line}  ${h.before}  ==>  ${h.after}`);
      }
    }
    process.exit(0);
  }
  const servers = detectInstalledLspServers(repoDir);
  if (asJson) console.log(JSON.stringify({ servers }, null, 2));
  else {
    for (const s of servers) {
      console.log(`  [${s.installed ? 'installed' : 'missing'}] ${s.language}: ${s.command}${s.projectDetected ? ' (project match)' : ''}`);
    }
  }
  process.exit(0);
}

if (cmd === 'runner') {
  const sub = (positionals[1] || 'list').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const { loadRemoteRunners, probeRemoteRunner, removeRemoteRunner, runOnRemoteRunner, upsertRemoteRunner } =
    await import(new URL('../server/remoteRunner.ts', import.meta.url).href);
  if (sub === 'add') {
    const name = (positionals[2] || '').trim();
    const target = (positionals[3] || '').trim();
    const remoteWorkdir = (positionals[4] || '').trim();
    if (!name || !target || !remoteWorkdir) {
      console.error('Usage: taksal runner add <name> <user@host> <remoteWorkdir> [--port 22] [--json]');
      process.exit(2);
    }
    const [userPart, hostPart] = target.includes('@') ? target.split('@', 2) : ['ubuntu', target];
    const port = Number(getFlagValue('--port') ?? 22) || 22;
    const res = upsertRemoteRunner(repoDir, {
      name,
      user: userPart,
      host: hostPart,
      port,
      remoteWorkdir,
      identityFile: getFlagValue('--identity') || undefined,
    });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else console.log(`Saved remote runner "${res.saved.name}" (${res.saved.user}@${res.saved.host}:${res.saved.port} -> ${res.saved.remoteWorkdir})`);
    process.exit(0);
  }
  if (sub === 'remove') {
    const name = (positionals[2] || '').trim();
    const res = removeRemoteRunner(repoDir, name);
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else console.log(res.removed ? `Removed runner "${name}".` : `Runner "${name}" not found.`);
    process.exit(0);
  }
  if (sub === 'probe' || sub === 'run') {
    const name = (positionals[2] || '').trim();
    const runner = loadRemoteRunners(repoDir).find((r) => r.name === name);
    if (!runner) {
      console.error(`Runner "${name}" not found in .taksal/runners.json`);
      process.exit(2);
    }
    if (sub === 'probe') {
      const probe = probeRemoteRunner(runner);
      if (asJson) console.log(JSON.stringify(probe, null, 2));
      else console.log(`[${probe.reachable ? 'ok' : 'unreachable'}] ${probe.target} — ${probe.note}`);
      process.exit(probe.reachable ? 0 : 1);
    }
    const remoteCmd = positionals.slice(3).join(' ').trim();
    if (!remoteCmd) {
      console.error('Usage: taksal runner run <name> "<cmd>" [--dry-run] [--json]');
      process.exit(2);
    }
    const out = await runOnRemoteRunner(runner, remoteCmd, { dryRun: rawArgs.includes('--dry-run') });
    if (asJson) console.log(JSON.stringify(out, null, 2));
    else {
      if (out.stdout) console.log(out.stdout);
      if (out.stderr) console.error(out.stderr);
    }
    process.exit(out.ok ? 0 : out.exitCode || 1);
  }
  const runners = loadRemoteRunners(repoDir);
  if (asJson) console.log(JSON.stringify({ runners }, null, 2));
  else if (runners.length === 0) console.log('No remote runners configured in .taksal/runners.json. Add one with: taksal runner add <name> <user@host> <dir>');
  else {
    for (const r of runners) console.log(`  ${r.name}: ${r.user}@${r.host}:${r.port} (${r.remoteWorkdir})`);
  }
  process.exit(0);
}

if (cmd === 'autofix') {
  const repoDir = resolve(process.cwd());
  const { loadPrAutoFixHistory } = await import(new URL('../server/prAutoFixer.ts', import.meta.url).href);
  const history = loadPrAutoFixHistory(repoDir);
  if (asJson) console.log(JSON.stringify({ history }, null, 2));
  else if (history.length === 0) console.log('No PR Bugbot auto-fix runs recorded yet in .taksal/pr-autofix.json.');
  else {
    for (const h of history) {
      console.log(`  [PR #${h.prNumber}] ${h.testsPassed ? 'PASS' : 'FAIL'} (${h.threadsAddressed} threads) — ${h.summary}`);
    }
  }
  process.exit(0);
}

if (cmd === 'spec') {
  const sub = (positionals[1] || 'show').trim().toLowerCase();
  const repoDir = resolve(process.cwd());
  const {
    addLivingSpecChecklistItem,
    appendLivingSpecContract,
    loadLivingSpec,
    saveLivingSpec,
    toggleLivingSpecChecklistItem,
  } = await import(new URL('../server/livingSpec.ts', import.meta.url).href);
  if (sub === 'init') {
    const goal = positionals.slice(2).join(' ').trim() || 'Coordinate parallel worktree agents against one shared spec.';
    const res = saveLivingSpec(repoDir, {
      title: getFlagValue('--title') || `${basename(repoDir)} Living Spec`,
      goal,
      updatedBy: 'cli',
    });
    if (asJson) console.log(JSON.stringify(res.spec, null, 2));
    else console.log(`Initialized .taksal/spec.md ("${res.spec.title}").`);
    process.exit(0);
  }
  if (sub === 'add-check') {
    const txt = positionals.slice(2).join(' ').trim();
    if (!txt) {
      console.error('Usage: taksal spec add-check "<acceptance item>" [--json]');
      process.exit(2);
    }
    const res = addLivingSpecChecklistItem(repoDir, txt, 'cli');
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else console.log(`Added checklist item ${res.added.id}: ${res.added.text}`);
    process.exit(0);
  }
  if (sub === 'check') {
    const id = (positionals[2] || '').trim();
    if (!id) {
      console.error('Usage: taksal spec check <itemId> [--json]');
      process.exit(2);
    }
    const res = toggleLivingSpecChecklistItem(repoDir, id, true, 'cli');
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else console.log(res.found ? `Checked off ${id} in .taksal/spec.md.` : `Checklist item "${id}" not found.`);
    process.exit(res.found ? 0 : 1);
  }
  if (sub === 'contract') {
    const txt = positionals.slice(2).join(' ').trim();
    if (!txt) {
      console.error('Usage: taksal spec contract "<shared interface/API contract>" [--json]');
      process.exit(2);
    }
    const res = appendLivingSpecContract(repoDir, txt, 'cli');
    if (asJson) console.log(JSON.stringify(res.spec, null, 2));
    else console.log(`Added contract to .taksal/spec.md (${res.spec.contracts.length} total).`);
    process.exit(0);
  }
  const loaded = loadLivingSpec(repoDir);
  if (asJson) console.log(JSON.stringify(loaded, null, 2));
  else if (!loaded.exists) console.log('No .taksal/spec.md yet. Create one with: taksal spec init "<goal>"');
  else {
    const done = loaded.spec.checklist.filter((c) => c.done).length;
    console.log(`${loaded.spec.title} (${done}/${loaded.spec.checklist.length} done)`);
    if (loaded.spec.goal) console.log(`Goal: ${loaded.spec.goal}`);
    for (const c of loaded.spec.contracts) console.log(`  [contract] ${c}`);
    for (const it of loaded.spec.checklist) console.log(`  [${it.done ? 'x' : ' '}] ${it.id} ${it.text}`);
  }
  process.exit(0);
}

if (cmd === 'review') {
  const targetDir = resolve(positionals[1] || process.cwd());
  const failOnHigh = rawArgs.includes('--fail-on-high');
  const { reviewWorktreeDiff } = await import(new URL('../server/diffReview.ts', import.meta.url).href);
  const report = await reviewWorktreeDiff(targetDir, null, { mode: 'fast' });
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`${report.summary} [verdict: ${report.verdict}]`);
    for (const f of report.findings) {
      console.log(`  [${f.severity.toUpperCase()}/${f.category}] ${f.file}:${f.line} — ${f.title}`);
    }
  }
  process.exit(failOnHigh && report.highCount > 0 ? 2 : 0);
}

if (cmd === 'eval') {
  const targetDir = resolve(positionals[1] || process.cwd());
  const trials = Math.max(1, Math.min(3, Number(flagValue('--trials') || 1)));
  const saveBaseline = rawArgs.includes('--save-baseline');
  const gate = rawArgs.includes('--gate');
  const { runSessionEvalSuite } = await import(new URL('../server/evals.ts', import.meta.url).href);
  const report = await runSessionEvalSuite({ trials, repoPath: targetDir, saveBaseline });
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const cmp = report.baselineComparison
      ? ` · baseline=${report.baselineComparison.ok ? 'PASS' : 'REGRESSED'}`
      : report.baselineSaved
        ? ' · baseline saved'
        : '';
    console.log(`Taksal Eval: ${report.passed}/${report.total} passed · pass@${report.trials}=${Math.round(report.passAtK * 100)}% · mean $${report.meanCostUsd.toFixed(4)}${cmp}`);
  }
  const failedGate = gate && (report.failed > 0 || !report.pausedAndResumed || (report.baselineComparison && !report.baselineComparison.ok));
  process.exit(failedGate ? 2 : 0);
}

if (cmd === 'acp-sessions') {
  const sub = (positionals[1] || 'list').toLowerCase();
  const {
    forkAcpSessionAtTurn,
    listDurableAcpSessions,
    replayAcpSessionHistory,
  } = await import(new URL('../server/acpSessionStore.ts', import.meta.url).href);

  if (sub === 'list') {
    const limit = Number(getFlagValue('--limit') || 30);
    const sessions = await listDurableAcpSessions({ limit: Number.isFinite(limit) ? limit : 30 });
    print({ count: sessions.length, sessions }, (r) => {
      if (r.sessions.length === 0) {
        console.log('No durable ACP sessions recorded yet (.taksal/acp-sessions.db).');
        return;
      }
      for (const s of r.sessions) {
        const parent = s.parentSessionId ? ` (forked from ${s.parentSessionId} @ turn ${s.forkedFromTurnIndex ?? 0})` : '';
        console.log(`- ${s.id} [${s.agentId}] ${s.status} · ${s.title}${parent}`);
      }
    });
    process.exit(0);
  }

  if (sub === 'replay') {
    const id = positionals[2];
    if (!id) {
      console.error('Usage: taksal acp-sessions replay <sessionId> [--turn <n>] [--json]');
      process.exit(1);
    }
    const rawTurn = getFlagValue('--turn');
    const upToTurnIndex = rawTurn != null ? Number(rawTurn) : undefined;
    const replayed = await replayAcpSessionHistory(id, {
      ...(upToTurnIndex != null && Number.isInteger(upToTurnIndex) ? { upToTurnIndex } : {}),
    });
    if (!replayed.bundle) {
      console.error(`ACP session "${id}" not found in durable store.`);
      process.exit(1);
    }
    print(replayed.bundle, (b) => {
      console.log(`ACP Session ${b.session.id} (${b.session.agentId}) · ${b.turns.length} turn(s) · ${b.totalTokensIn} in / ${b.totalTokensOut} out`);
      for (const t of b.turns) {
        console.log(`  [#${t.turnIndex}] User: ${t.prompt.slice(0, 120)}`);
        console.log(`       Assistant: ${t.assistantText.slice(0, 140)}`);
      }
    });
    process.exit(0);
  }

  if (sub === 'fork') {
    const id = positionals[2];
    if (!id) {
      console.error('Usage: taksal acp-sessions fork <sessionId> [--turn <n>] [--title <title>] [--branch <branch>] [--json]');
      process.exit(1);
    }
    const rawTurn = getFlagValue('--turn');
    const upToTurnIndex = rawTurn != null ? Number(rawTurn) : undefined;
    const forked = await forkAcpSessionAtTurn(id, {
      ...(upToTurnIndex != null && Number.isInteger(upToTurnIndex) ? { upToTurnIndex } : {}),
      ...(getFlagValue('--title') ? { title: getFlagValue('--title') } : {}),
      ...(getFlagValue('--branch') ? { branch: getFlagValue('--branch') } : {}),
    });
    if (!forked) {
      console.error(`ACP session "${id}" not found in durable store.`);
      process.exit(1);
    }
    print(forked, (f) => {
      console.log(`Forked ${f.session.parentSessionId} -> ${f.session.id} (${f.turns.length} turns, upToTurnIndex=${f.session.forkedFromTurnIndex ?? 'latest'})`);
    });
    process.exit(0);
  }

  console.error('Usage: taksal acp-sessions [list | replay <id> | fork <id> --turn <n>] [--json]');
  process.exit(1);
}

if (cmd === 'workflows') {
  const targetDir = resolve(positionals[1] || process.cwd());
  const { discoverRepoWorkflowTemplates } = await import(new URL('../server/workflows.ts', import.meta.url).href);
  const templates = await discoverRepoWorkflowTemplates(targetDir);
  if (asJson) {
    console.log(JSON.stringify(templates, null, 2));
  } else {
    for (const wf of templates) {
      console.log(`- ${wf.slug} [${wf.source}] (${wf.nodes.length} tasks): ${wf.name} — ${wf.description}`);
    }
  }
  process.exit(0);
}

if (cmd === 'workflow') {
  const sub = (positionals[1] || '').toLowerCase();
  if (sub !== 'run' || !positionals[2]) {
    console.error('Usage: taksal workflow run <slug> [repoDir] [--dry-run] [--json]');
    process.exit(1);
  }
  const slug = positionals[2];
  const targetDir = resolve(positionals[3] || process.cwd());
  const dryRun = rawArgs.includes('--dry-run');
  const { buildTaskDagPlan, discoverRepoWorkflowTemplates, executeTaskDag } = await import(
    new URL('../server/workflows.ts', import.meta.url).href,
  );
  const templates = await discoverRepoWorkflowTemplates(targetDir);
  const chosen = templates.find((t) => t.slug === slug);
  if (!chosen) {
    console.error(`Workflow template "${slug}" not found. Run \`taksal workflows\` to list available templates.`);
    process.exit(1);
  }
  const plan = buildTaskDagPlan(chosen.nodes);
  if (dryRun) {
    print({ slug: chosen.slug, name: chosen.name, dryRun: true, plan }, (r) => {
      console.log(`Dry-run DAG "${r.name}" (${r.plan.waves.length} waves, ${r.plan.collisions.length} collisions)`);
      r.plan.waves.forEach((wave, idx) => {
        console.log(`  Wave ${idx + 1}: ${wave.map((n) => `${n.id}(${n.role})`).join(', ')}`);
      });
    });
    process.exit(plan.ok ? 0 : 2);
  }
  const result = await executeTaskDag({
    nodes: chosen.nodes,
    async runTask(node, upstream) {
      const up = Object.keys(upstream);
      return {
        ok: true,
        summary: `[${node.role}] ${node.title}${up.length ? ` (from ${up.join(', ')})` : ''}`,
        tokensUsed: Math.max(100, node.prompt.length),
      };
    },
  });
  print({ slug: chosen.slug, name: chosen.name, dryRun: false, result }, (r) => {
    console.log(r.result.summary);
    for (const o of r.result.outcomes) {
      console.log(`  Wave ${o.waveIndex + 1} [${o.status}] ${o.role}/${o.id}: ${o.summary}`);
    }
  });
  process.exit(result.ok ? 0 : 1);
}

if (cmd === 'daemon') {
  const sub = (positionals[1] || 'status').toLowerCase();
  const stateDir = getFlagValue('--state-dir');
  const { startDaemon, stopDaemon, getDaemonStatus, readDaemonLogs } = await import(
    new URL('../server/daemon.ts', import.meta.url).href,
  );

  if (sub === 'start') {
    const portNum = Number.parseInt(String(port), 10) || 4111;
    const scheduler = rawArgs.includes('--scheduler') || process.env.TAKSAL_SCHEDULER === '1';
    const syncGithub = rawArgs.includes('--sync-github') || process.env.TAKSAL_SCHEDULER_SYNC_GITHUB === '1';
    const intervalSec = Math.max(10, Number(getFlagValue('--interval') ?? '60') || 60);
    const desktopNotify = !rawArgs.includes('--no-notify');
    const result = await startDaemon({
      taksalRoot,
      port: portNum,
      dbPath,
      scheduler,
      syncGithub,
      intervalSec,
      desktopNotify,
      stateDir,
    });
    print(result, (r) => {
      console.log(r.message);
      console.log(`  url: ${r.state.url} · log: ${r.state.logPath}`);
    });
    process.exit(result.ok ? 0 : 1);
  }

  if (sub === 'stop') {
    const result = await stopDaemon({ stateDir });
    print(result, (r) => console.log(r.message));
    process.exit(result.ok ? 0 : 1);
  }

  if (sub === 'logs') {
    const lineCount = Math.max(1, Number(getFlagValue('--lines') ?? '50') || 50);
    const result = readDaemonLogs({ stateDir, lines: lineCount });
    print(result, (r) => {
      if (!r.exists || r.lines.length === 0) {
        console.log(`No daemon logs yet (${r.logPath}).`);
        return;
      }
      console.log(r.lines.join('\n'));
    });
    process.exit(0);
  }

  // Default: status
  const status = await getDaemonStatus({ stateDir, probeHttp: true });
  print(status, (s) => {
    if (!s.running) {
      console.log(
        s.stale
          ? `Taksal daemon is not running (stale pid ${s.state?.pid ?? '?'} — run \`taksal daemon stop\` or \`start\`).`
          : 'Taksal daemon is stopped.',
      );
      return;
    }
    console.log(
      `Taksal daemon running (pid ${s.state?.pid}) on ${s.state?.url} [${s.healthy ? 'healthy' : 'unhealthy'}] · uptime ${s.uptimeSec}s · scheduler=${s.state?.scheduler ? 'on' : 'off'}`,
    );
    console.log(`  log: ${s.logPath}`);
  });
  process.exit(0);
}

if (cmd === 'memory') {
  const { loadRepoMemory, addRepoMemoryEntry, removeRepoMemoryEntry } = await import(
    new URL('../server/memory.ts', import.meta.url).href,
  );
  const sub = (positionals[1] || 'list').toLowerCase();
  const repoDir = process.cwd();
  if (sub === 'add') {
    const title = getFlagValue('--title') || positionals[2] || '';
    const content = positionals.slice(getFlagValue('--title') ? 2 : 3).join(' ').trim();
    const category = getFlagValue('--category') || 'architecture';
    if (!title || !content) {
      console.error('Usage: taksal memory add "<title>" "<content>" [--category architecture|testing|pitfall|style|decision]');
      process.exit(1);
    }
    const res = addRepoMemoryEntry(repoDir, { category, title, content, source: 'cli' });
    print(res, (r) => console.log(`Saved memory ${r.entry.id} [${r.entry.category}]: ${r.entry.title}`));
    process.exit(0);
  }
  if (sub === 'remove' || sub === 'rm') {
    const entryId = positionals[2] || '';
    if (!entryId) {
      console.error('Usage: taksal memory remove <entryId>');
      process.exit(1);
    }
    const res = removeRepoMemoryEntry(repoDir, entryId);
    print(res, (r) => console.log(r.removed ? `Removed ${entryId}.` : `Entry ${entryId} not found.`));
    process.exit(0);
  }
  const entries = loadRepoMemory(repoDir);
  print(entries, (list) => {
    if (!list.length) return console.log('No repo memory entries in .taksal/memory.json.');
    for (const e of list) {
      console.log(`- ${e.id} [${e.category}] ${e.title}: ${e.content}`);
    }
  });
  process.exit(0);
}

if (cmd === 'personas') {
  const { discoverRepoPersonas } = await import(new URL('../server/memory.ts', import.meta.url).href);
  const targetDir = resolve(positionals[1] || process.cwd());
  const personas = discoverRepoPersonas(targetDir);
  print(personas, (list) => {
    for (const p of list) {
      console.log(`- ${p.slug} [${p.source}/${p.role}/${p.recommendedTier}]: ${p.name} — ${p.summary}`);
    }
  });
  process.exit(0);
}

if (cmd === 'mcp-config') {
  const mcpUrl = `${baseUrl}/api/apps/taksal/v1/$mcp`;
  const config = {
    mcpServers: {
      taksal: { type: 'http', url: mcpUrl },
      'taksal-stdio': { command: 'npx', args: ['taksal', 'mcp', '--url', baseUrl] },
    },
  };
  if (asJson) {
    console.log(JSON.stringify(config, null, 2));
  } else {
    console.log('# Add Taksal MCP directly to Claude Code:');
    console.log(`claude mcp add --transport http taksal ${mcpUrl}\n`);
    console.log('# Or paste into .mcp.json (Claude Code / Cursor / Codex / Gemini CLI):');
    console.log(JSON.stringify(config, null, 2));
  }
  process.exit(0);
}

if (cmd === 'mcp') {
  // Stdio JSON-RPC 2.0 MCP bridge -> Taksal's Streamable HTTP MCP endpoint (/api/apps/taksal/v1/$mcp).
  // Supports both NDJSON (MCP 2025-03-26 / Claude Code / Codex / Cursor) and Content-Length framing.
  const mcpUrl = `${baseUrl}/api/apps/taksal/v1/$mcp`;
  const origin = new URL(baseUrl).origin;
  let sessionIdHeader = null;
  let buffer = Buffer.alloc(0);
  let useContentLengthFraming = false;

  const writeResponse = (payloadStr) =>
    new Promise((resolveWrite) => {
      if (!payloadStr) return resolveWrite();
      const out = useContentLengthFraming
        ? `Content-Length: ${Buffer.byteLength(payloadStr, 'utf8')}\r\n\r\n${payloadStr}`
        : `${payloadStr}\n`;
      if (process.stdout.write(out)) {
        resolveWrite();
      } else {
        process.stdout.once('drain', resolveWrite);
      }
    });

  const forwardMessage = async (rawJson) => {
    let msg;
    try {
      msg = JSON.parse(rawJson);
    } catch {
      return;
    }
    const isNotification = msg.id === undefined || msg.id === null;
    try {
      const headers = {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        origin,
        ...(sessionIdHeader ? { 'mcp-session-id': sessionIdHeader } : {}),
      };
      const res = await fetch(mcpUrl, {
        method: 'POST',
        headers,
        body: rawJson,
      });
      const sid = res.headers.get('mcp-session-id');
      if (sid) sessionIdHeader = sid;
      if (isNotification || res.status === 202 || res.status === 204) return;
      const bodyText = (await res.text()).trim();
      if (!bodyText) return;
      const jsonLine = bodyText.startsWith('data:')
        ? bodyText
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trim())
            .filter(Boolean)
            .pop()
        : bodyText;
      if (jsonLine) await writeResponse(jsonLine);
    } catch (err) {
      if (!isNotification) {
        await writeResponse(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            error: {
              code: -32000,
              message: `Taksal MCP bridge could not reach ${mcpUrl} (is Taksal running? Start it with \`npx taksal\`): ${err instanceof Error ? err.message : String(err)}`,
            },
          }),
        );
      }
    }
  };

  let queue = Promise.resolve();
  const enqueue = (rawJson) => {
    queue = queue.then(() => forwardMessage(rawJson));
  };

  const drainBuffer = () => {
    while (buffer.length > 0) {
      const asStr = buffer.toString('utf8');
      if (/^Content-Length:\s*\d+/i.test(asStr)) {
        useContentLengthFraming = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerText = buffer.subarray(0, headerEnd).toString('utf8');
        const m = /Content-Length:\s*(\d+)/i.exec(headerText);
        if (!m) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const len = Number.parseInt(m[1], 10);
        const total = headerEnd + 4 + len;
        if (buffer.length < total) return;
        const body = buffer.subarray(headerEnd + 4, total).toString('utf8').trim();
        buffer = buffer.subarray(total);
        if (body) enqueue(body);
      } else {
        const nl = buffer.indexOf('\n');
        if (nl === -1) return;
        const line = buffer.subarray(0, nl).toString('utf8').trim();
        buffer = buffer.subarray(nl + 1);
        if (line) enqueue(line);
      }
    }
  };

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    drainBuffer();
  });
  process.stdin.on('end', () => {
    void queue.finally(() => {
      process.stdout.end(() => process.exit(0));
    });
  });
  await new Promise(() => {});
}

if (cmd === 'bootstrap') {
  const result = bootstrapFirstRun({ targetDir: launchDirArg, demo: rawArgs.includes('--demo') });
  print(result, (r) =>
    console.log(`Taksal ready (${r.mode}) · repo: ${r.repoSlug ?? r.repoPath} · db: ${r.dbPath}`),
  );
  process.exit(0);
}

if (cmd === 'scheduler') {
  const { runSchedulerTick, startBackgroundScheduler } = await import('../server/scheduler.ts');
  const once = rawArgs.includes('--once');
  const dryRun = rawArgs.includes('--dry-run');
  const syncGithub = rawArgs.includes('--sync-github');
  const intervalSec = Math.max(10, Number(getFlagValue('--interval') ?? '60') || 60);

  if (once || dryRun) {
    const report = await runSchedulerTick({ dbPath, baseUrl, dryRun, syncGithub });
    print(report, (r) => {
      console.log(
        `Taksal Scheduler (${r.dryRun ? 'dry-run' : 'live'}) @ ${r.ranAt} · 24h spend: ${r.spentTokens24h.toLocaleString()}/${r.dailyTokenCap.toLocaleString()} tok`,
      );
      if (r.githubSynced) console.log('  GitHub Cockpit synced.');
      for (const t of r.triggered) {
        console.log(`  [${t.status}] #${t.routineId} ${t.routineName} (${t.triggerSource}) — ${t.reason}`);
      }
      for (const s of r.skipped) {
        console.log(`  [skipped] #${s.routineId} ${s.routineName} — ${s.skipReason}`);
      }
      for (const e of r.errors) {
        console.error(`  [error] ${e}`);
      }
      if (!r.triggered.length && !r.skipped.length && !r.errors.length) {
        console.log('  No routines due right now.');
      }
    });
    process.exit(report.errors.length > 0 ? 1 : 0);
  }

  console.log(`Starting Taksal Background Scheduler (interval=${intervalSec}s, syncGithub=${syncGithub}, url=${baseUrl})...`);
  const handle = startBackgroundScheduler({ dbPath, baseUrl, intervalSec, syncGithub });
  const stopAndExit = () => {
    handle.stop();
    process.exit(0);
  };
  process.on('SIGINT', stopAndExit);
  process.on('SIGTERM', stopAndExit);
  await new Promise(() => {});
}

if (cmd === 'start' || cmd === 'dev' || cmd === 'up') {
  const demo = rawArgs.includes('--demo');
  const enableScheduler =
    rawArgs.includes('--scheduler') || process.env.TAKSAL_SCHEDULER === '1' || process.env.TAKSAL_SCHEDULER === 'true';
  const syncGithub = rawArgs.includes('--sync-github') || process.env.TAKSAL_SCHEDULER_SYNC_GITHUB === '1';
  const intervalSec = Math.max(10, Number(getFlagValue('--interval') ?? '60') || 60);
  const boot = bootstrapFirstRun({ targetDir: launchDirArg, demo });
  const mistriBin = resolveMistriBin();
  const configPath = resolveMistriConfigPath();
  const usePrebuilt = cmd !== 'dev' && !rawArgs.includes('--source') && hasPrebuiltDist();
  const prebuiltJobsPath = resolve(taksalRoot, 'dist', 'server', 'jobs.mjs');
  const mistriArgs =
    cmd === 'dev'
      ? ['dev', '--app', '.', '--config', configPath, '--port', String(port)]
      : usePrebuilt
        ? [
            '--app',
            resolve(taksalRoot, 'dist'),
            '--commands',
            resolve(taksalRoot, 'dist', 'server', 'commands.mjs'),
            ...(existsSync(prebuiltJobsPath) ? ['--jobs', prebuiltJobsPath] : []),
            '--config',
            configPath,
            '--port',
            String(port),
          ]
        : ['--app', '.', '--config', configPath, '--port', String(port)];
  console.log(
    `Starting Taksal ${pkgVersion}${usePrebuilt ? ' (prebuilt)' : ''} on http://127.0.0.1:${port} (${boot.mode === 'demo' ? 'demo showcase' : `repo: ${boot.repoSlug}`}${enableScheduler ? ', scheduler ON' : ''})...`,
  );
  const noOpen =
    rawArgs.includes('--no-open') ||
    process.env.TAKSAL_NO_OPEN === '1' ||
    Boolean(process.env.CI) ||
    !process.stdout.isTTY;
  const appWindowMode =
    rawArgs.includes('--app') ||
    process.env.TAKSAL_APP_MODE === '1' ||
    process.env.TAKSAL_APP_MODE === 'true';

  const bundledBinDir = resolve(taksalRoot, 'node_modules/.bin');
  const childPath = [bundledBinDir, process.env.PATH ?? ''].filter(Boolean).join(process.platform === 'win32' ? ';' : ':');
  const child = spawn(mistriBin, mistriArgs, {
    cwd: taksalRoot,
    env: { ...process.env, PATH: childPath, TAKSAL_DB: dbPath },
    stdio: 'inherit',
  });

  let stopBrowserPoll = false;
  if (!noOpen) {
    const launchUrl = `http://localhost:${port}/`;
    void (async () => {
      const deadline = Date.now() + 30_000;
      while (!stopBrowserPoll && Date.now() < deadline) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/`);
          if (res.ok) {
            if (appWindowMode) {
              const { launchDesktopAppWindow } = await import('../server/desktopApp.ts');
              const launched = launchDesktopAppWindow(launchUrl, { fallbackToTab: true });
              console.log(launched.message);
            } else {
              const opener =
                process.platform === 'darwin'
                  ? { cmd: 'open', args: [launchUrl] }
                  : process.platform === 'win32'
                    ? { cmd: 'cmd', args: ['/c', 'start', '', launchUrl] }
                    : { cmd: 'xdg-open', args: [launchUrl] };
              try {
                const p = spawn(opener.cmd, opener.args, { stdio: 'ignore', detached: true });
                p.unref();
                console.log(
                  `Opening Taksal IDE in your browser: ${launchUrl} (tip: use --app for frameless desktop window, or --no-open to disable)`,
                );
              } catch {
                // ignore headless systems without a browser opener
              }
            }
            return;
          }
        } catch {
          // wait until server listens
        }
        await new Promise((r) => setTimeout(r, 350));
      }
    })();
  }

  let schedulerHandle = null;
  if (enableScheduler) {
    const { startBackgroundScheduler } = await import('../server/scheduler.ts');
    schedulerHandle = startBackgroundScheduler({
      dbPath,
      baseUrl: `http://127.0.0.1:${port}`,
      intervalSec,
      syncGithub,
    });
  }
  const forward = (sig) => {
    stopBrowserPoll = true;
    schedulerHandle?.stop();
    try {
      child.kill(sig);
    } catch {
      // ignore
    }
  };
  process.on('SIGINT', () => forward('SIGINT'));
  process.on('SIGTERM', () => forward('SIGTERM'));
  child.on('exit', (code) => {
    stopBrowserPoll = true;
    schedulerHandle?.stop();
    process.exit(code ?? 0);
  });
  await new Promise(() => {});
}

if (WRITE_COMMANDS.has(cmd)) {
  try {
    if (cmd === 'ask') {
      const prompt = positionals.slice(1).join(' ').trim();
      if (!prompt) throw new Error('Usage: taksal ask "<prompt>" [--session <id>] [--json]');
      let targetSessionId = Number(getFlagValue('--session') ?? 0) || 0;
      if (!targetSessionId) {
        const listRes = await apiRequest('/api/rows/session?sort=updated_at+desc&limit=1');
        const firstRow = Array.isArray(listRes?.rows) ? listRes.rows[0] : null;
        targetSessionId = Number(firstRow?.id ?? 0);
      }
      if (!targetSessionId) {
        throw new Error('No active session found. Start Taksal or pass --session <id>.');
      }
      const res = await runCommand('sendPrompt', { id: targetSessionId }, { prompt });
      print(res, (r) => console.log(r.result?.message ?? JSON.stringify(r.result)));
    } else if (cmd === 'handoff') {
      const id = requireInt(positionals[1], 'sessionId');
      const title = getFlagValue('--title');
      const res = await runCommand('handoffSession', { id }, title ? { title } : {});
      print(res, (r) => console.log(r.result?.message ?? `Handed off session #${id}.`));
    } else if (cmd === 'prompt') {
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

if (!existsSync(dbPath)) {
  if (cmd === 'status') {
    const summary = {
      db: dbPath,
      initialized: false,
      needsYouApprovals: 0,
      activeWorkspaces: 0,
      openSessions: 0,
      multiRepoSessions: 0,
      readyProviders: 0,
      totalTokens: 0,
    };
    print(summary, (s) => {
      console.log('Taksal Control Plane (not initialized yet — run "taksal start" or "taksal bootstrap")');
      console.log(`  Database : ${s.db}`);
    });
    process.exit(0);
  }
  if (cmd === 'stats') {
    const days = Math.min(90, Math.max(1, Number(getFlagValue('--days') ?? 7) || 7));
    const repoDir = positionals[1] ? resolve(process.cwd(), positionals[1]) : process.cwd();
    const { computeWorkspaceAnalyticsFromRows, loadRoutingPolicy } = await import('../server/analytics.ts');
    const report = computeWorkspaceAnalyticsFromRows({
      days,
      sessions: [],
      messages: [],
      providers: [],
      routineRunsCount: 0,
      toolCallsCount: 0,
      pendingApprovalsCount: 0,
    });
    const policy = await loadRoutingPolicy(repoDir);
    print({ report, policy, initialized: false }, ({ report: r, policy: p }) => {
      console.log(`Taksal Cost & Efficiency Intelligence (${r.days}d · clean state)`);
      console.log(`  Sessions         : 0 (run "taksal start" to begin tracking)`);
      console.log(`  Routing policy   : ${p.preset} (cap $${p.dailyUsdCap}/day · step-down ≥${p.budgetStepDownPct}%)`);
    });
    process.exit(0);
  }
  const msg = `No Taksal database found at ${dbPath}. Run "taksal start" or "taksal bootstrap" first.`;
  if (asJson) {
    console.error(JSON.stringify({ ok: false, error: msg, db: dbPath }));
  } else {
    console.error(msg);
  }
  process.exit(1);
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
  } else if (cmd === 'export') {
    const sessionId = requireInt(positionals[1], 'sessionId');
    const format = (getFlagValue('--format') ?? 'html').trim().toLowerCase() === 'md' ? 'md' : 'html';
    const outPath = getFlagValue('--out');
    const { buildSessionReplayHtml, buildSessionReplayMarkdown, loadSessionReplayFromSqlite } = await import(
      '../server/replayReport.ts'
    );
    const replay = loadSessionReplayFromSqlite(dbPath, sessionId);
    if (!replay) {
      throw new Error(`Session #${sessionId} not found in ${dbPath}.`);
    }
    const content = format === 'md' ? buildSessionReplayMarkdown(replay) : buildSessionReplayHtml(replay);
    if (outPath) {
      const absOut = resolve(process.cwd(), outPath);
      writeFileSync(absOut, content, 'utf8');
      print(
        { ok: true, sessionId, format, outPath: absOut, bytes: Buffer.byteLength(content, 'utf8') },
        (r) => console.log(`Exported ${r.format.toUpperCase()} replay for session #${r.sessionId} → ${r.outPath} (${r.bytes} bytes)`),
      );
    } else if (asJson) {
      console.log(JSON.stringify({ ok: true, sessionId, format, bytes: Buffer.byteLength(content, 'utf8'), content }, null, 2));
    } else {
      process.stdout.write(content);
    }
  } else if (cmd === 'stats') {
    const days = Math.min(90, Math.max(1, Number(getFlagValue('--days') ?? 7) || 7));
    const repoDir = positionals[1] ? resolve(process.cwd(), positionals[1]) : process.cwd();
    const { computeWorkspaceAnalytics, loadRoutingPolicy } = await import('../server/analytics.ts');
    const report = computeWorkspaceAnalytics(dbPath, days);
    const policy = await loadRoutingPolicy(repoDir);
    print({ report, policy }, ({ report: r, policy: p }) => {
      console.log(`Taksal Cost & Efficiency Intelligence (${r.days}d)`);
      console.log(`  Sessions         : ${r.totals.sessions} (${r.totals.activeSessions} active · ${r.totals.turns} turns)`);
      console.log(`  Tokens           : ${r.totals.tokensUsed.toLocaleString()} (${r.totals.cacheHitPct}% cache hit · ${r.totals.tokensSaved.toLocaleString()} pruned)`);
      console.log(`  Estimated spend  : $${r.totals.estimatedUsd.toFixed(4)}`);
      console.log(`  Routing policy   : ${p.preset} (cap $${p.dailyUsdCap}/day · step-down ≥${p.budgetStepDownPct}%)`);
      if (r.models.length > 0) {
        console.log('  Models:');
        for (const m of r.models) {
          console.log(`    ${m.model}: ${m.tokens.toLocaleString()} tok · ${m.messages} calls · $${m.estimatedUsd.toFixed(4)}`);
        }
      }
    });
  } else if (cmd === 'remote') {
    const { buildRemoteCompanionInfo } = await import('../server/remoteCompanion.ts');
    const info = buildRemoteCompanionInfo({ port: Number(port) || 4111 });
    print(info, (r) => {
      console.log(`Taksal Remote & Mobile Companion (port ${r.port})`);
      for (const ep of r.endpoints) {
        console.log(`  [${ep.kind}] ${ep.label}: ${ep.url}`);
      }
      console.log(`  Pairing URL : ${r.pairingUrl}`);
      console.log(`  Mistri $mcp : ${r.mcpEndpointUrl}`);
      console.log(`  Tip         : Start with --host 0.0.0.0 to reach over LAN/Tailscale`);
    });
  } else {
    console.error(`Unknown command "${cmd}". Run "taksal --help" for read and control subcommands.`);
    process.exitCode = 1;
  }
} finally {
  db.close();
}
