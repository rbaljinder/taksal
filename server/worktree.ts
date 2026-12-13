/**
 * Taksal Git worktree & sandbox helpers built directly on `@mistriwork/acp`
 * (`createWorktreeSandbox`, `createWorkspaceSandbox`).
 */
import { parseCheckoutStatus } from '../shared/checkout.ts';
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  createWorkspaceSandbox,
  createWorktreeSandbox,
  type WorkspaceSandbox,
  type WorktreeSandbox,
} from '@mistriwork/acp';

export interface ProvisionedWorktree {
  readonly worktreePath: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly mode: 'git-worktree' | 'isolated-sandbox';
  readonly setupOutput?: string;
  readonly sandbox: WorkspaceSandbox | WorktreeSandbox;
}

export interface DiffFileStat {
  readonly path: string;
  readonly status: 'M' | 'A' | 'D' | 'R' | 'U';
  readonly additions: number;
  readonly deletions: number;
}

export interface WorktreeDiffReport {
  readonly branch: string;
  readonly filesChanged: number;
  readonly insertions: number;
  readonly deletions: number;
  readonly files: readonly DiffFileStat[];
  readonly unifiedDiff: string;
  readonly diffSummary: string;
}

const IGNORED_DIRS = new Set(['.git', 'node_modules', '.mistri', '.taksal', 'dist', '.next']);

/** Safely quote any argument for POSIX /bin/sh using single quotes (prevents backtick/$() expansion). */
export function shellQuote(value: string): string {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

export function defaultWorktreePath(repoSlug: string, branch: string): string {
  const safeSlug = repoSlug.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'repo';
  const safeBranch = branch.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'branch';
  return resolve(process.cwd(), '.taksal/worktrees', safeSlug, safeBranch);
}

export function openWorktreeSandbox(worktreePath: string): WorkspaceSandbox {
  return createWorkspaceSandbox({ rootDir: resolve(worktreePath), defaultTimeoutMs: 30_000 });
}

/**
 * Provision an isolated Git worktree via `@mistriwork/acp`'s `createWorktreeSandbox`.
 * Falls back to an initialized local Git sandbox directory when `repoPath` is not a
 * committed Git repository (for example, synthetic test fixtures or fresh folders).
 */
export async function provisionWorktree(options: {
  readonly repoPath: string;
  readonly repoSlug: string;
  readonly branch: string;
  readonly baseBranch?: string;
  readonly worktreePath?: string;
  readonly setupScript?: string | null;
}): Promise<ProvisionedWorktree> {
  const repoDir = resolve(options.repoPath);
  const baseBranch = options.baseBranch?.trim() || 'main';
  const worktreeDir = resolve(options.worktreePath ?? defaultWorktreePath(options.repoSlug, options.branch));

  let mode: 'git-worktree' | 'isolated-sandbox' = 'git-worktree';
  let sandbox: WorkspaceSandbox | WorktreeSandbox;

  const repoProbe = existsSync(repoDir)
    ? await createWorkspaceSandbox({ rootDir: repoDir }).exec('git rev-parse --verify HEAD')
    : { exitCode: 1, stdout: '', stderr: '' };

  if (repoProbe.exitCode === 0) {
    try {
      const baseRefProbe = await createWorkspaceSandbox({ rootDir: repoDir }).exec(
        `git rev-parse --verify ${shellQuote(baseBranch)}`,
      );
      sandbox = await createWorktreeSandbox({
        repoDir,
        branch: options.branch,
        worktreeDir,
        baseRef: baseRefProbe.exitCode === 0 ? baseBranch : 'HEAD',
        createBranch: true,
      });
    } catch {
      mode = 'isolated-sandbox';
      await mkdir(worktreeDir, { recursive: true });
      sandbox = createWorkspaceSandbox({ rootDir: worktreeDir });
      await sandbox.exec(`git init -b ${shellQuote(options.branch)}`);
    }
  } else {
    mode = 'isolated-sandbox';
    await mkdir(worktreeDir, { recursive: true });
    sandbox = createWorkspaceSandbox({ rootDir: worktreeDir });
    await sandbox.exec(`git init -b ${shellQuote(options.branch)}`);
  }

  let setupOutput: string | undefined;
  if (options.setupScript?.trim()) {
    const res = await sandbox.exec(options.setupScript.trim(), { timeoutMs: 45_000 });
    const combined = `${res.stdout}\n${res.stderr}`.trim();
    if (combined) setupOutput = combined.slice(0, 1200);
  }

  return {
    worktreePath: worktreeDir,
    branch: options.branch,
    baseBranch,
    mode,
    setupOutput,
    sandbox,
  };
}

/** List relative file paths inside a worktree (for `<DefaultFileTree>` and `list_files` tool). */
export async function listWorktreeFiles(worktreePath: string, limit = 120): Promise<string[]> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) return [];

  const results: string[] = [];
  async function walk(dir: string): Promise<void> {
    if (results.length >= limit) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (results.length >= limit) break;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        results.push(relative(root, full).split('\\').join('/'));
      }
    }
  }
  await walk(root);
  return results.sort();
}

/**
 * Inspect tracked AND untracked worktree changes, returning accurate counts plus
 * valid unified `diff --git` text ready for `@mistriwork/agent-ui`'s `parseUnifiedDiff`.
 */
export async function inspectWorktreeDiff(worktreePath: string): Promise<WorktreeDiffReport> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) {
    return {
      branch: 'detached',
      filesChanged: 0,
      insertions: 0,
      deletions: 0,
      files: [],
      unifiedDiff: '',
      diffSummary: 'Worktree path not yet materialized on disk.',
    };
  }

  const sandbox = createWorkspaceSandbox({ rootDir: root });
  const branchRes = await sandbox.exec('git rev-parse --abbrev-ref HEAD');
  const branch = branchRes.exitCode === 0 && branchRes.stdout.trim() ? branchRes.stdout.trim() : 'HEAD';

  const statusRes = await sandbox.exec('git status --porcelain -uall');
  const statusLines = statusRes.stdout
    .split('\n')
    .map((line: string) => line.replace(/\r$/, ''))
    .filter((line: string) => line.length >= 4);

  // Include indexed edits, even on an unborn branch where HEAD is unavailable.
  const base = branchRes.exitCode === 0 ? 'HEAD' : '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
  const numstatRes = await sandbox.exec(`git diff --numstat ${base}`);
  const statMap = new Map<string, { additions: number; deletions: number }>();
  for (const line of numstatRes.stdout.split('\n')) {
    const parts = line.split('\t');
    if (parts.length >= 3) {
      const additions = Number.parseInt(parts[0] ?? '0', 10) || 0;
      const deletions = Number.parseInt(parts[1] ?? '0', 10) || 0;
      statMap.set(parts[2]!.trim(), { additions, deletions });
    }
  }

  const trackedDiff = (await sandbox.exec(`git diff --no-color ${base}`)).stdout;
  const untrackedPatches: string[] = [];
  const files: DiffFileStat[] = [];

  for (const line of statusLines) {
    const code = line.slice(0, 2);
    const rawPath = line.slice(3).trim();
    const path = rawPath.includes(' -> ') ? rawPath.split(' -> ').pop()!.trim() : rawPath;

    let status: DiffFileStat['status'] = 'M';
    if (code === '??') status = 'U';
    else if (code.includes('A')) status = 'A';
    else if (code.includes('D')) status = 'D';
    else if (code.includes('R')) status = 'R';

    if (status === 'U') {
      const content = await readFile(join(root, path), 'utf8').catch(() => '');
      const contentLines = content.length ? content.split('\n') : [];
      const capped = contentLines.slice(0, 80);
      files.push({ path, status: 'A', additions: contentLines.length, deletions: 0 });
      untrackedPatches.push(
        [
          `diff --git a/${path} b/${path}`,
          'new file mode 100644',
          '--- /dev/null',
          `+++ b/${path}`,
          `@@ -0,0 +1,${capped.length} @@`,
          ...capped.map((l) => `+${l}`),
          ...(contentLines.length > 80 ? [`+... (${contentLines.length - 80} more lines truncated)`] : []),
        ].join('\n'),
      );
    } else {
      const counts = statMap.get(path) ?? { additions: 0, deletions: 0 };
      files.push({ path, status, additions: counts.additions, deletions: counts.deletions });
    }
  }

  const insertions = files.reduce((sum, f) => sum + f.additions, 0);
  const deletions = files.reduce((sum, f) => sum + f.deletions, 0);
  const unifiedDiff = [trackedDiff.trim(), ...untrackedPatches].filter(Boolean).join('\n\n').slice(0, 22_000);

  const diffSummary =
    files.length === 0
      ? `Working tree clean on ${branch}.`
      : [
          `${files.length} file(s) changed (+${insertions} / -${deletions}) on ${branch}:`,
          ...files.map((f) => `  [${f.status}] ${f.path} (+${f.additions} -${f.deletions})`),
          ...(unifiedDiff ? ['', unifiedDiff] : []),
        ].join('\n');

  return {
    branch,
    filesChanged: files.length,
    insertions,
    deletions,
    files,
    unifiedDiff,
    diffSummary,
  };
}

/** Stage and commit all worktree changes inside the sandbox. */
export async function commitWorktree(
  worktreePath: string,
  commitMessage: string,
): Promise<{ readonly sha: string; readonly summary: string }> {
  const sandbox = createWorkspaceSandbox({ rootDir: resolve(worktreePath) });
  await sandbox.exec('git add -A');
  const res = await sandbox.exec(
    `git -c user.name="Taksal" -c user.email="taksal@local" commit -m ${shellQuote(commitMessage.trim())}`,
  );
  if (res.exitCode !== 0) {
    throw new Error(`git commit failed: ${(res.stderr || res.stdout).trim()}`);
  }
  const shaRes = await sandbox.exec('git rev-parse --short HEAD');
  return {
    sha: shaRes.stdout.trim() || 'committed',
    summary: commitMessage.trim(),
  };
}

/** Remove an isolated worktree cleanly (using git worktree remove + fallback rm). */
export async function removeWorktree(repoPath: string, worktreePath: string): Promise<void> {
  const repoDir = resolve(repoPath);
  const wtDir = resolve(worktreePath);
  if (repoDir === wtDir) throw new Error('Cannot remove the original project folder.');
  if (existsSync(repoDir)) {
    const repoSandbox = createWorkspaceSandbox({ rootDir: repoDir });
    const res = await repoSandbox.exec(`git worktree remove --force ${shellQuote(wtDir)}`);
    if (res.exitCode === 0) return;
  }
  if (existsSync(wtDir)) {
    await rm(wtDir, { recursive: true, force: true });
  }
  if (existsSync(repoDir)) {
    await createWorkspaceSandbox({ rootDir: repoDir }).exec('git worktree prune');
  }
}

export interface WorktreeSearchHit {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly preview: string;
}

export interface WorktreeSearchOptions {
  readonly maxHits?: number;
  readonly regex?: boolean;
  readonly caseSensitive?: boolean;
  readonly glob?: string;
}

export interface WorktreeSearchReport {
  readonly query: string;
  readonly engine: 'ripgrep' | 'node';
  readonly totalMatches: number;
  readonly truncated: boolean;
  readonly hits: readonly WorktreeSearchHit[];
}

const execFileAsync = promisify(execFile);

/**
 * Fast, root-contained ripgrep-powered search across the entire worktree (no 320-file blind spot),
 * supporting regex, case-sensitivity, and glob filters (`*.ts`, `!*.test.ts`), with graceful Node fallback.
 */
export async function searchWorktreeFiles(
  rootPath: string,
  query: string,
  maxHitsOrOpts: number | WorktreeSearchOptions = 60,
): Promise<WorktreeSearchReport> {
  const root = resolve(rootPath);
  const needle = query.trim();
  const opts: WorktreeSearchOptions =
    typeof maxHitsOrOpts === 'number' ? { maxHits: maxHitsOrOpts } : maxHitsOrOpts;
  const maxHits = Math.max(1, Math.min(200, opts.maxHits ?? 60));

  if (!needle || !existsSync(root)) {
    return { query: needle, engine: 'node', totalMatches: 0, truncated: false, hits: [] };
  }

  // Primary engine: ripgrep (`rg --json`) for sub-50ms full-repo search with regex & glob support.
  try {
    const rgArgs = [
      '--json',
      '--line-number',
      '--column',
      '--max-filesize',
      '512K',
      '--glob',
      '!.git',
      '--glob',
      '!node_modules',
      '--glob',
      '!dist',
      '--glob',
      '!.next',
      '--glob',
      '!build',
      '--glob',
      '!coverage',
    ];
    if (!opts.caseSensitive) rgArgs.push('--ignore-case');
    if (!opts.regex) rgArgs.push('--fixed-strings');
    if (opts.glob?.trim()) {
      for (const g of opts.glob.split(',').map((s) => s.trim()).filter(Boolean)) {
        rgArgs.push('--glob', g);
      }
    }
    rgArgs.push('--', needle, '.');

    let stdout = '';
    try {
      const res = await execFileAsync('rg', rgArgs, {
        cwd: root,
        maxBuffer: 4 * 1024 * 1024,
        timeout: 12_000,
      });
      stdout = res.stdout;
    } catch (err: unknown) {
      // rg exits 1 when there are zero matches (normal); exit 2 or ENOENT means fallback.
      const e = err as { code?: number | string; stdout?: string };
      if (e.code === 1) {
        return { query: needle, engine: 'ripgrep', totalMatches: 0, truncated: false, hits: [] };
      }
      if (typeof e.stdout === 'string' && e.stdout.includes('"type":"match"')) {
        stdout = e.stdout;
      } else {
        throw err;
      }
    }

    const hits: WorktreeSearchHit[] = [];
    let totalMatches = 0;
    let truncated = false;

    for (const rawLine of stdout.split('\n')) {
      if (!rawLine) continue;
      let ev: {
        type?: string;
        data?: {
          path?: { text?: string };
          lines?: { text?: string };
          line_number?: number;
          submatches?: Array<{ start?: number }>;
        };
      };
      try {
        ev = JSON.parse(rawLine);
      } catch {
        continue;
      }
      if (ev.type !== 'match' || !ev.data?.path?.text) continue;
      totalMatches += 1;
      if (hits.length < maxHits) {
        const relPath = ev.data.path.text.replace(/^\.\//, '');
        hits.push({
          path: relPath,
          line: Number(ev.data.line_number ?? 1),
          column: Number(ev.data.submatches?.[0]?.start ?? 0) + 1,
          preview: String(ev.data.lines?.text ?? '').trim().slice(0, 180),
        });
      } else {
        truncated = true;
      }
    }
    return { query: needle, engine: 'ripgrep', totalMatches, truncated, hits };
  } catch {
    // Fall through to pure-Node search if `rg` is unavailable or regex syntax is invalid.
  }

  let matcher: ((lineText: string) => number) | null = null;
  if (opts.regex) {
    try {
      const re = new RegExp(needle, opts.caseSensitive ? '' : 'i');
      matcher = (lineText) => {
        const m = re.exec(lineText);
        return m ? m.index : -1;
      };
    } catch {
      matcher = null;
    }
  }
  if (!matcher) {
    const targetNeedle = opts.caseSensitive ? needle : needle.toLowerCase();
    matcher = (lineText) => (opts.caseSensitive ? lineText : lineText.toLowerCase()).indexOf(targetNeedle);
  }

  const globRules = (opts.glob ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((raw) => {
      const negated = raw.startsWith('!');
      const pat = negated ? raw.slice(1) : raw;
      const escaped = pat
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*/g, '__GLOBSTAR__')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '[^/]')
        .replace(/__GLOBSTAR__/g, '.*');
      const anchored = pat.includes('/') ? `^${escaped}$` : `(?:^|/)${escaped}$`;
      return { negated, re: new RegExp(anchored, 'i') };
    });
  const includeGlobs = globRules.filter((r) => !r.negated);
  const excludeGlobs = globRules.filter((r) => r.negated);
  const matchesGlob = (relPath: string): boolean => {
    if (includeGlobs.length > 0 && !includeGlobs.some((r) => r.re.test(relPath))) return false;
    if (excludeGlobs.some((r) => r.re.test(relPath))) return false;
    return true;
  };

  const files = await listWorktreeFiles(root, 1200);
  const hits: WorktreeSearchHit[] = [];
  let totalMatches = 0;
  let truncated = false;

  for (const relPath of files) {
    if (globRules.length > 0 && !matchesGlob(relPath)) continue;
    const absPath = join(root, relPath);
    const raw = await readFile(absPath).catch(() => null);
    if (!raw || raw.length === 0 || raw.length > 262_144) continue;
    if (raw.includes(0)) continue;

    const text = raw.toString('utf8');
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i]!;
      const col = matcher(lineText);
      if (col < 0) continue;
      totalMatches += 1;
      if (hits.length < maxHits) {
        hits.push({
          path: relPath,
          line: i + 1,
          column: col + 1,
          preview: lineText.trim().slice(0, 180),
        });
      } else {
        truncated = true;
      }
    }
  }

  return { query: needle, engine: 'node', totalMatches, truncated, hits };
}

export interface WorktreeSymbolEntry {
  readonly name: string;
  readonly kind: 'function' | 'class' | 'interface' | 'type' | 'command' | 'table' | 'const';
  readonly path: string;
  readonly line: number;
  readonly signature: string;
}

const SYMBOL_REGEX =
  /^(?:export\s+)?(?:async\s+)?(function|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)|^export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*defineCommand\b|^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)|^(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)|^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)/;

/** Index exported functions, classes, interfaces, types, Mistri commands, and SQL tables across a worktree. */
export async function indexWorktreeSymbols(
  rootPath: string,
  query = '',
  limit = 80,
): Promise<WorktreeSymbolEntry[]> {
  const root = resolve(rootPath);
  if (!existsSync(root)) return [];
  const q = query.trim().toLowerCase();

  const report = await searchWorktreeFiles(
    root,
    '^(export\\s+)?(async\\s+)?(function|class|interface|type)\\s+[A-Za-z_$]|^export\\s+const\\s+[A-Za-z_$][A-Za-z0-9_$]*\\s*=\\s*defineCommand|^CREATE\\s+TABLE|^(def|class)\\s+[A-Za-z_]|^func\\s+',
    { maxHits: 200, regex: true, caseSensitive: false },
  );

  const out: WorktreeSymbolEntry[] = [];
  const seen = new Set<string>();
  for (const h of report.hits) {
    if (h.path.endsWith('.d.ts')) continue;
    const m = SYMBOL_REGEX.exec(h.preview);
    if (!m) continue;
    let kind: WorktreeSymbolEntry['kind'] = 'function';
    let name = '';
    if (m[1] && m[2]) {
      kind = m[1].toLowerCase() as WorktreeSymbolEntry['kind'];
      name = m[2];
    } else if (m[3]) {
      kind = 'command';
      name = m[3];
    } else if (m[4]) {
      kind = 'table';
      name = m[4];
    } else if (m[5]) {
      kind = h.preview.startsWith('class') ? 'class' : 'function';
      name = m[5];
    } else if (m[6]) {
      kind = 'function';
      name = m[6];
    }
    if (!name) continue;
    if (q && !name.toLowerCase().includes(q) && !h.path.toLowerCase().includes(q)) continue;
    const key = `${h.path}:${h.line}:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      kind,
      path: h.path,
      line: h.line,
      signature: h.preview.slice(0, 120),
    });
    if (out.length >= limit) break;
  }
  return out;
}

export interface MultiWorktreeSearchTarget {
  readonly workspaceId: number;
  readonly repositoryId?: number;
  readonly repoAlias: string;
  readonly rootPath: string;
  readonly attached?: boolean;
}

export interface MultiWorktreeSearchHit extends WorktreeSearchHit {
  readonly workspaceId: number;
  readonly repositoryId?: number;
  readonly repoAlias: string;
  readonly attached?: boolean;
}

export interface MultiWorktreeSearchReport {
  readonly query: string;
  readonly engine: 'ripgrep' | 'node';
  readonly totalMatches: number;
  readonly truncated: boolean;
  readonly hits: readonly MultiWorktreeSearchHit[];
}

/** Search across multiple workspaces (attached or all registered repositories) with regex/glob support. */
export async function searchMultiWorktreeFiles(
  targets: readonly MultiWorktreeSearchTarget[],
  query: string,
  maxHitsOrOpts: number | WorktreeSearchOptions = 80,
): Promise<MultiWorktreeSearchReport> {
  const needle = query.trim();
  const opts: WorktreeSearchOptions =
    typeof maxHitsOrOpts === 'number' ? { maxHits: maxHitsOrOpts } : maxHitsOrOpts;
  const maxHits = Math.max(1, Math.min(200, opts.maxHits ?? 80));

  if (!needle || targets.length === 0) {
    return { query: needle, engine: 'node', totalMatches: 0, truncated: false, hits: [] };
  }

  const perTargetLimit = Math.max(20, Math.ceil(maxHits / Math.max(1, targets.length)) + 10);
  const hits: MultiWorktreeSearchHit[] = [];
  let totalMatches = 0;
  let truncated = false;
  let engine: 'ripgrep' | 'node' = 'node';

  for (const target of targets) {
    const report = await searchWorktreeFiles(target.rootPath, needle, {
      ...opts,
      maxHits: perTargetLimit,
    });
    if (report.engine === 'ripgrep') engine = 'ripgrep';
    totalMatches += report.totalMatches;
    if (report.truncated) truncated = true;
    for (const h of report.hits) {
      if (hits.length < maxHits) {
        hits.push({
          ...h,
          workspaceId: target.workspaceId,
          ...(target.repositoryId != null ? { repositoryId: target.repositoryId } : {}),
          repoAlias: target.repoAlias,
          ...(target.attached !== undefined ? { attached: target.attached } : {}),
        });
      } else {
        truncated = true;
      }
    }
  }

  return { query: needle, engine, totalMatches, truncated, hits };
}

/**
 * Safely revert a single modified/untracked file (or all unstaged changes when `filePath` is omitted/`*`)
 * inside an isolated worktree, blocking any path traversal or `.git` mutation.
 */
export async function revertWorktreeFile(
  worktreePath: string,
  filePath?: string,
): Promise<{ readonly revertedTarget: string; readonly diff: WorktreeDiffReport }> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) {
    throw new Error('Worktree directory is not materialized on disk.');
  }

  const sandbox = createWorkspaceSandbox({ rootDir: root });
  const target = filePath?.trim();

  if (!target || target === '*') {
    await sandbox.exec('git reset --hard HEAD');
    await sandbox.exec('git clean -fd');
    return { revertedTarget: 'all uncommitted changes', diff: await inspectWorktreeDiff(root) };
  }

  const normalized = target.replace(/^\/+/, '').replace(/\\/g, '/');
  const absTarget = resolve(root, normalized);
  if (absTarget === root || !absTarget.startsWith(`${root}/`) || normalized === '.git' || normalized.startsWith('.git/')) {
    throw new Error(`Refused to revert unsafe path "${target}".`);
  }

  const trackedProbe = await sandbox.exec(`git ls-files --error-unmatch -- ${shellQuote(normalized)}`);
  if (trackedProbe.exitCode === 0) {
    // Handle both modified tracked files and newly staged files.
    await sandbox.exec(`git reset HEAD -- ${shellQuote(normalized)}`);
    const checkoutRes = await sandbox.exec(`git checkout -- ${shellQuote(normalized)}`);
    if (checkoutRes.exitCode !== 0 && existsSync(absTarget)) {
      await rm(absTarget, { recursive: true, force: true });
    }
  } else if (existsSync(absTarget)) {
    await rm(absTarget, { recursive: true, force: true });
  } else {
    throw new Error(`File "${normalized}" has no changes to revert.`);
  }

  return { revertedTarget: normalized, diff: await inspectWorktreeDiff(root) };
}

export interface MergeWorktreeResult {
  readonly ok: boolean;
  readonly sha: string;
  readonly targetBranch: string;
  readonly summary: string;
  readonly conflicts: readonly string[];
}

/**
 * Merge a worktree's branch into the repository's default branch with clean working-tree
 * verification and automatic `git merge --abort` on conflicts.
 */
export async function mergeWorktreeBranch(
  repoPath: string,
  branch: string,
  baseBranch?: string,
): Promise<MergeWorktreeResult> {
  const repoDir = resolve(repoPath);
  if (!existsSync(repoDir)) {
    throw new Error('Repository path does not exist on disk.');
  }
  const repoSandbox = createWorkspaceSandbox({ rootDir: repoDir });

  const headCheck = await repoSandbox.exec('git rev-parse --verify HEAD');
  if (headCheck.exitCode !== 0) {
    throw new Error('Repository has no commits yet — commit on the repository before merging worktrees.');
  }

  const branchCheck = await repoSandbox.exec(`git rev-parse --verify ${shellQuote(branch)}`);
  if (branchCheck.exitCode !== 0) {
    throw new Error(`Branch "${branch}" was not found in ${repoDir}. Commit changes in the worktree first.`);
  }

  const dirtyCheck = await repoSandbox.exec('git status --porcelain --untracked-files=no');
  if (dirtyCheck.stdout.trim().length > 0) {
    throw new Error('Repository working tree has uncommitted tracked changes; commit or stash them before merging.');
  }

  const currentRes = await repoSandbox.exec('git rev-parse --abbrev-ref HEAD');
  const currentBranch = currentRes.stdout.trim() || 'HEAD';
  const desiredBase = baseBranch?.trim() || currentBranch;
  let targetBranch = currentBranch;

  if (desiredBase !== currentBranch) {
    const baseExists = await repoSandbox.exec(`git rev-parse --verify ${shellQuote(desiredBase)}`);
    if (baseExists.exitCode === 0) {
      const co = await repoSandbox.exec(`git checkout ${shellQuote(desiredBase)}`);
      if (co.exitCode !== 0) {
        throw new Error(`Unable to check out target branch "${desiredBase}": ${(co.stderr || co.stdout).trim()}`);
      }
      targetBranch = desiredBase;
    }
  }

  const mergeRes = await repoSandbox.exec(
    `git -c user.name="Taksal" -c user.email="taksal@local" merge --no-edit ${shellQuote(branch)}`,
  );

  if (mergeRes.exitCode !== 0) {
    const conflictRes = await repoSandbox.exec('git diff --name-only --diff-filter=U');
    const conflicts = conflictRes.stdout
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    await repoSandbox.exec('git merge --abort');
    return {
      ok: false,
      sha: '',
      targetBranch,
      summary: (mergeRes.stderr || mergeRes.stdout || 'Merge conflict detected; merge aborted cleanly.').trim().slice(0, 400),
      conflicts,
    };
  }

  const shaRes = await repoSandbox.exec('git rev-parse --short HEAD');
  return {
    ok: true,
    sha: shaRes.stdout.trim() || 'merged',
    targetBranch,
    summary: (mergeRes.stdout || `Merged ${branch} into ${targetBranch}.`).trim().slice(0, 400),
    conflicts: [],
  };
}

// First-run discovery needs counts only. Avoid reading file contents into the
// command journal or persisting a patch until the user explicitly opens it.
export async function inspectCheckout(root: string) {
  const status = await execGit(root, ['--no-optional-locks', 'status', '--porcelain=v1', '--branch', '-z', '-uall']);
  return status.exitCode === 0 ? parseCheckoutStatus(status.stdout) : null;
}

export interface WorktreeGitState {
  readonly stagedFiles: readonly string[];
  readonly stashCount: number;
  readonly headShortSha: string;
  readonly lastCommitSubject: string;
}

/** Inspect staged file paths, stash count, and HEAD commit info inside an isolated worktree. */
export async function inspectWorktreeGitState(worktreePath: string): Promise<WorktreeGitState> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) {
    return { stagedFiles: [], stashCount: 0, headShortSha: '', lastCommitSubject: '' };
  }
  const sandbox = createWorkspaceSandbox({ rootDir: root });
  const [stagedRes, stashRes, headRes] = await Promise.all([
    sandbox.exec('git diff --cached --name-only'),
    sandbox.exec('git stash list'),
    sandbox.exec('git log -n 1 --pretty=format:%h%x09%s'),
  ]);
  const stagedFiles = stagedRes.exitCode === 0
    ? stagedRes.stdout.split('\n').map((s) => s.trim()).filter(Boolean)
    : [];
  const stashCount = stashRes.exitCode === 0
    ? stashRes.stdout.split('\n').map((s) => s.trim()).filter(Boolean).length
    : 0;
  const [headShortSha = '', lastCommitSubject = ''] =
    headRes.exitCode === 0 ? headRes.stdout.trim().split('\t') : ['', ''];
  return { stagedFiles, stashCount, headShortSha, lastCommitSubject };
}

export type WorktreeGitOpKind = 'inspect' | 'stage' | 'unstage' | 'stash' | 'stash_pop' | 'amend' | 'rebase';

export interface WorktreeGitOpResult {
  readonly ok: boolean;
  readonly op: WorktreeGitOpKind;
  readonly message: string;
  readonly conflicts: readonly string[];
  readonly state: WorktreeGitState;
}

/**
 * Execute granular Git staging / stash / amend / rebase operations strictly inside
 * the worktree root (with traversal protection and clean conflict abort on rebase).
 */
export async function runWorktreeGitOp(
  worktreePath: string,
  input: {
    readonly op: WorktreeGitOpKind;
    readonly filePath?: string;
    readonly message?: string;
    readonly baseBranch?: string;
  },
): Promise<WorktreeGitOpResult> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) {
    throw new Error('Worktree directory does not exist on disk.');
  }
  const sandbox = createWorkspaceSandbox({ rootDir: root });

  const resolveSafeRel = (raw?: string): string | null => {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\0')) {
      throw new Error(`Invalid relative file path: "${trimmed}"`);
    }
    const candidate = resolve(root, trimmed);
    if (candidate !== root && !candidate.startsWith(`${root}/`)) {
      throw new Error(`Path escapes worktree root: "${trimmed}"`);
    }
    return trimmed;
  };

  if (input.op === 'inspect') {
    const state = await inspectWorktreeGitState(root);
    return {
      ok: true,
      op: 'inspect',
      message: `${state.stagedFiles.length} staged · ${state.stashCount} stash(es)`,
      conflicts: [],
      state,
    };
  }

  if (input.op === 'stage') {
    const rel = resolveSafeRel(input.filePath);
    const res = await sandbox.exec(rel ? `git add -- ${shellQuote(rel)}` : 'git add -A');
    const state = await inspectWorktreeGitState(root);
    return {
      ok: res.exitCode === 0,
      op: 'stage',
      message: res.exitCode === 0 ? (rel ? `Staged ${rel}` : 'Staged all changes') : (res.stderr || res.stdout).trim().slice(0, 240),
      conflicts: [],
      state,
    };
  }

  if (input.op === 'unstage') {
    const rel = resolveSafeRel(input.filePath);
    const res = await sandbox.exec(rel ? `git reset HEAD -- ${shellQuote(rel)}` : 'git reset HEAD');
    const state = await inspectWorktreeGitState(root);
    return {
      ok: res.exitCode === 0,
      op: 'unstage',
      message: res.exitCode === 0 ? (rel ? `Unstaged ${rel}` : 'Unstaged all changes') : (res.stderr || res.stdout).trim().slice(0, 240),
      conflicts: [],
      state,
    };
  }

  if (input.op === 'stash') {
    const label = (input.message?.trim() || 'taksal worktree stash').slice(0, 120);
    const res = await sandbox.exec(`git stash push -u -m ${shellQuote(label)}`);
    const state = await inspectWorktreeGitState(root);
    return {
      ok: res.exitCode === 0,
      op: 'stash',
      message: res.exitCode === 0 ? (res.stdout.trim() || 'Stashed worktree changes.') : (res.stderr || res.stdout).trim().slice(0, 240),
      conflicts: [],
      state,
    };
  }

  if (input.op === 'stash_pop') {
    const res = await sandbox.exec('git stash pop');
    const state = await inspectWorktreeGitState(root);
    return {
      ok: res.exitCode === 0,
      op: 'stash_pop',
      message: res.exitCode === 0 ? 'Applied and popped latest stash.' : (res.stderr || res.stdout).trim().slice(0, 240),
      conflicts: [],
      state,
    };
  }

  if (input.op === 'amend') {
    const customMsg = input.message?.trim();
    const cmd = customMsg
      ? `git -c user.name="Taksal" -c user.email="taksal@local" commit --amend -m ${shellQuote(customMsg)}`
      : 'git -c user.name="Taksal" -c user.email="taksal@local" commit --amend --no-edit';
    const res = await sandbox.exec(cmd);
    const state = await inspectWorktreeGitState(root);
    return {
      ok: res.exitCode === 0,
      op: 'amend',
      message: res.exitCode === 0 ? `Amended commit (${state.headShortSha}).` : (res.stderr || res.stdout).trim().slice(0, 240),
      conflicts: [],
      state,
    };
  }

  // rebase
  const target = (input.baseBranch?.trim() || 'main').replace(/[^A-Za-z0-9._/-]/g, '');
  const res = await sandbox.exec(
    `git -c user.name="Taksal" -c user.email="taksal@local" rebase ${shellQuote(target)}`,
  );
  if (res.exitCode !== 0) {
    const confRes = await sandbox.exec('git diff --name-only --diff-filter=U');
    const conflicts = confRes.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
    await sandbox.exec('git rebase --abort');
    const state = await inspectWorktreeGitState(root);
    return {
      ok: false,
      op: 'rebase',
      message: `Rebase onto ${target} conflicted and was aborted cleanly: ${(res.stderr || res.stdout).trim().slice(0, 200)}`,
      conflicts,
      state,
    };
  }
  const state = await inspectWorktreeGitState(root);
  return {
    ok: true,
    op: 'rebase',
    message: `Rebased cleanly onto ${target} (${state.headShortSha}).`,
    conflicts: [],
    state,
  };
}

export interface ParsedPatchHunk {
  readonly index: number;
  readonly header: string;
  readonly oldStart: number;
  readonly newStart: number;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string;
}

/**
 * Splits a single-file unified diff patch into standalone single-hunk patches suitable
 * for `git apply --cached` (hunk stage/unstage) or `git apply -R` (hunk revert).
 */
export function splitPatchIntoHunks(filePatch: string): readonly ParsedPatchHunk[] {
  const normalized = filePatch.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const headerLines: string[] = [];
  const hunkRanges: Array<{ start: number; header: string }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.startsWith('@@ ')) {
      hunkRanges.push({ start: i, header: line });
    } else if (hunkRanges.length === 0) {
      headerLines.push(line);
    }
  }

  if (hunkRanges.length === 0) return [];
  const prefix = headerLines.join('\n').trimEnd();
  if (!prefix) return [];

  return hunkRanges.map((h, idx) => {
    const end = idx + 1 < hunkRanges.length ? hunkRanges[idx + 1]!.start : lines.length;
    const bodyLines = lines.slice(h.start, end);
    while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] === '') {
      bodyLines.pop();
    }
    let additions = 0;
    let deletions = 0;
    for (let j = 1; j < bodyLines.length; j += 1) {
      const l = bodyLines[j]!;
      if (l.startsWith('+') && !l.startsWith('+++')) additions += 1;
      else if (l.startsWith('-') && !l.startsWith('---')) deletions += 1;
    }
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(h.header);
    const oldStart = m ? Number(m[1]) : 1;
    const newStart = m ? Number(m[2]) : 1;
    const patch = `${prefix}\n${bodyLines.join('\n')}\n`;
    return {
      index: idx,
      header: h.header,
      oldStart,
      newStart,
      additions,
      deletions,
      patch,
    };
  });
}

export type WorktreeHunkOpKind =
  | 'stage_hunk'
  | 'unstage_hunk'
  | 'revert_hunk'
  | 'check_patch'
  | 'apply_patch';

export interface WorktreeHunkOpResult {
  readonly ok: boolean;
  readonly op: WorktreeHunkOpKind;
  readonly message: string;
  readonly state: WorktreeGitState;
}

async function execGitWithStdin(
  cwd: string,
  args: readonly string[],
  stdinText: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return await new Promise((resolvePromise) => {
    const child = spawn('git', [...args], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_PAGER: 'cat' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (c: Buffer | string) => {
      stdout += String(c);
    });
    child.stderr?.on('data', (c: Buffer | string) => {
      stderr += String(c);
    });
    child.on('error', (err) => {
      resolvePromise({ exitCode: 1, stdout, stderr: `${stderr}\n${err.message}`.trim() });
    });
    child.on('close', (code) => {
      resolvePromise({ exitCode: typeof code === 'number' ? code : 1, stdout: stdout.trim(), stderr: stderr.trim() });
    });
    const payload = stdinText.endsWith('\n') ? stdinText : `${stdinText}\n`;
    child.stdin?.end(payload, 'utf8');
  });
}

/**
 * Safely applies a single-hunk or full unified diff patch inside an isolated Git worktree
 * using `git apply` over stdin (zero shell interpolation, path-traversal paths rejected).
 */
export async function runWorktreeHunkOp(
  worktreePath: string,
  input: {
    readonly op: WorktreeHunkOpKind;
    readonly patchText: string;
  },
): Promise<WorktreeHunkOpResult> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) {
    throw new Error(`Worktree path does not exist: ${root}`);
  }
  const patchText = input.patchText.replace(/\r\n/g, '\n');
  if (!patchText.trim() || !patchText.includes('@@ ')) {
    const state = await inspectWorktreeGitState(root);
    return {
      ok: false,
      op: input.op,
      message: 'Patch text must contain at least one unified diff hunk (@@ ... @@).',
      state,
    };
  }

  // Reject any path traversal in diff headers before invoking git apply.
  for (const line of patchText.split('\n')) {
    if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('diff --git ')) {
      if (/(?:^|[\s/])\.\.(?:\/|$)/.test(line)) {
        throw new Error('Patch header contains parent-directory traversal (..), blocked by worktree policy.');
      }
    }
  }

  if (input.op === 'check_patch') {
    const chk = await execGitWithStdin(root, ['apply', '--check', '--whitespace=nowarn', '-'], patchText);
    const state = await inspectWorktreeGitState(root);
    return {
      ok: chk.exitCode === 0,
      op: 'check_patch',
      message:
        chk.exitCode === 0
          ? 'Patch passed `git apply --check` cleanly and is ready to apply.'
          : `Patch dry-run failed: ${(chk.stderr || chk.stdout || 'unknown error').slice(0, 220)}`,
      state,
    };
  }

  if (input.op === 'apply_patch') {
    const chk = await execGitWithStdin(root, ['apply', '--check', '--whitespace=nowarn', '-'], patchText);
    if (chk.exitCode !== 0) {
      const state = await inspectWorktreeGitState(root);
      return {
        ok: false,
        op: 'apply_patch',
        message: `Patch dry-run failed (nothing modified): ${(chk.stderr || chk.stdout || 'conflict').slice(0, 220)}`,
        state,
      };
    }
    const res = await execGitWithStdin(root, ['apply', '--whitespace=nowarn', '-'], patchText);
    const state = await inspectWorktreeGitState(root);
    return {
      ok: res.exitCode === 0,
      op: 'apply_patch',
      message:
        res.exitCode === 0
          ? 'Applied unified patch cleanly to worktree.'
          : `Patch apply failed: ${(res.stderr || res.stdout).slice(0, 220)}`,
      state,
    };
  }

  const gitArgs =
    input.op === 'stage_hunk'
      ? ['apply', '--cached', '--unidiff-zero', '--whitespace=nowarn', '-']
      : input.op === 'unstage_hunk'
        ? ['apply', '--cached', '-R', '--unidiff-zero', '--whitespace=nowarn', '-']
        : ['apply', '-R', '--unidiff-zero', '--whitespace=nowarn', '-'];

  const res = await execGitWithStdin(root, gitArgs, patchText);
  const state = await inspectWorktreeGitState(root);
  const verb =
    input.op === 'stage_hunk'
      ? 'Staged hunk'
      : input.op === 'unstage_hunk'
        ? 'Unstaged hunk'
        : 'Reverted hunk';
  return {
    ok: res.exitCode === 0,
    op: input.op,
    message:
      res.exitCode === 0
        ? `${verb} cleanly (${state.stagedFiles.length} staged file(s)).`
        : `${verb} failed: ${(res.stderr || res.stdout || 'patch mismatch').slice(0, 220)}`,
    state,
  };
}

export interface WorktreeCommitEntry {
  readonly sha: string;
  readonly shortSha: string;
  readonly subject: string;
  readonly author: string;
  readonly relativeDate: string;
  readonly isoDate: string;
}

const VALID_GIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

async function execGit(
  cwd: string,
  args: readonly string[],
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
  try {
    const res = await promisify(execFile)('git', [...args], {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', PAGER: 'cat' },
    });
    return { exitCode: 0, stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') };
  } catch (err) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: String(e.stdout ?? ''),
      stderr: String(e.stderr ?? e.message ?? ''),
    };
  }
}

/** List recent commits on the worktree's current branch. */
export async function listWorktreeCommits(
  worktreePath: string,
  limit = 20,
): Promise<readonly WorktreeCommitEntry[]> {
  const root = resolve(worktreePath);
  const clamped = Math.max(1, Math.min(50, Math.round(limit)));
  const res = await execGit(root, [
    'log',
    `-${clamped}`,
    '--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%cr%x1f%cI',
  ]);
  if (res.exitCode !== 0 || !res.stdout.trim()) return [];
  const entries: WorktreeCommitEntry[] = [];
  for (const line of res.stdout.trim().split('\n')) {
    const parts = line.split('\x1f');
    if (parts.length < 6) continue;
    entries.push({
      sha: parts[0]!.trim(),
      shortSha: parts[1]!.trim(),
      subject: parts[2]!.trim(),
      author: parts[3]!.trim(),
      relativeDate: parts[4]!.trim(),
      isoDate: parts[5]!.trim(),
    });
  }
  return entries;
}

/** Inspect a specific commit's unified patch safely (strict SHA validation). */
export async function inspectWorktreeCommitDiff(
  worktreePath: string,
  sha: string,
): Promise<{
  readonly ok: boolean;
  readonly sha: string;
  readonly subject: string;
  readonly stat: string;
  readonly patch: string;
  readonly error?: string;
}> {
  const trimmed = sha.trim();
  if (!VALID_GIT_SHA_RE.test(trimmed)) {
    return {
      ok: false,
      sha: trimmed,
      subject: '',
      stat: '',
      patch: '',
      error: 'Invalid commit SHA format.',
    };
  }
  const root = resolve(worktreePath);
  const [metaRes, patchRes] = await Promise.all([
    execGit(root, ['show', '--no-patch', '--pretty=format:%s%n---STAT---', '--stat', trimmed]),
    execGit(root, ['show', '--format=', '--patch', trimmed]),
  ]);
  if (patchRes.exitCode !== 0) {
    return {
      ok: false,
      sha: trimmed,
      subject: '',
      stat: '',
      patch: '',
      error: (patchRes.stderr || 'Commit not found').trim().slice(0, 220),
    };
  }
  const [subjectLine = '', statBody = ''] = metaRes.stdout.split('---STAT---');
  return {
    ok: true,
    sha: trimmed,
    subject: subjectLine.trim(),
    stat: statBody.trim(),
    patch: patchRes.stdout.slice(0, 120_000),
  };
}

export type WorktreeCommitOpKind = 'cherry_pick' | 'squash_last';

/** Execute safe worktree commit operations: cherry-pick a SHA or squash the last N local commits. */
export async function runWorktreeCommitOp(input: {
  readonly worktreePath: string;
  readonly op: WorktreeCommitOpKind;
  readonly sha?: string;
  readonly count?: number;
  readonly message?: string;
}): Promise<{
  readonly ok: boolean;
  readonly op: WorktreeCommitOpKind;
  readonly message: string;
  readonly commits: readonly WorktreeCommitEntry[];
}> {
  const root = resolve(input.worktreePath);
  if (input.op === 'cherry_pick') {
    const sha = (input.sha ?? '').trim();
    if (!VALID_GIT_SHA_RE.test(sha)) {
      return {
        ok: false,
        op: 'cherry_pick',
        message: 'Cherry-pick requires a valid 7-40 character hex commit SHA.',
        commits: await listWorktreeCommits(root, 15),
      };
    }
    const res = await execGit(root, ['cherry-pick', sha]);
    if (res.exitCode !== 0) {
      await execGit(root, ['cherry-pick', '--abort']);
      return {
        ok: false,
        op: 'cherry_pick',
        message: `Cherry-pick ${sha.slice(0, 8)} conflicted and was cleanly aborted: ${(res.stderr || res.stdout).slice(0, 200)}`,
        commits: await listWorktreeCommits(root, 15),
      };
    }
    return {
      ok: true,
      op: 'cherry_pick',
      message: `Cherry-picked commit ${sha.slice(0, 8)} cleanly onto current branch.`,
      commits: await listWorktreeCommits(root, 15),
    };
  }

  // squash_last: soft-reset HEAD~N and recommit cleanly (requires clean worktree and >= 2 commits)
  const count = Math.max(2, Math.min(20, Math.round(input.count ?? 2)));
  const statusRes = await execGit(root, ['status', '--porcelain']);
  if (statusRes.stdout.trim().length > 0) {
    return {
      ok: false,
      op: 'squash_last',
      message: 'Commit or stash uncommitted working-tree changes before squashing commits.',
      commits: await listWorktreeCommits(root, 15),
    };
  }
  const existing = await listWorktreeCommits(root, count + 1);
  if (existing.length <= count) {
    return {
      ok: false,
      op: 'squash_last',
      message: `Cannot squash last ${count} commits: branch needs at least ${count + 1} commits in history.`,
      commits: existing,
    };
  }
  const combinedMsg =
    input.message?.trim() ||
    existing
      .slice(0, count)
      .reverse()
      .map((c) => c.subject)
      .join(' + ');
  const resetRes = await execGit(root, ['reset', '--soft', `HEAD~${count}`]);
  if (resetRes.exitCode !== 0) {
    return {
      ok: false,
      op: 'squash_last',
      message: `Soft reset failed: ${(resetRes.stderr || resetRes.stdout).slice(0, 200)}`,
      commits: await listWorktreeCommits(root, 15),
    };
  }
  const commitRes = await execGit(root, [
    '-c',
    'user.name=Taksal Operator',
    '-c',
    'user.email=taksal@local.dev',
    'commit',
    '-m',
    combinedMsg,
  ]);
  return {
    ok: commitRes.exitCode === 0,
    op: 'squash_last',
    message:
      commitRes.exitCode === 0
        ? `Squashed last ${count} commits into "${combinedMsg.slice(0, 80)}".`
        : `Squash commit failed: ${(commitRes.stderr || commitRes.stdout).slice(0, 200)}`,
    commits: await listWorktreeCommits(root, 15),
  };
}

export interface BlameLineEntry {
  readonly line: number;
  readonly shortSha: string;
  readonly author: string;
  readonly date: string;
  readonly summary: string;
}

/** Run path-contained `git blame --line-porcelain` on a file inside the worktree. */
export async function blameWorktreeFile(
  worktreePath: string,
  relPath: string,
): Promise<{
  readonly ok: boolean;
  readonly path: string;
  readonly lines: readonly BlameLineEntry[];
  readonly error?: string;
}> {
  const root = resolve(worktreePath);
  const cleaned = relPath.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..')) {
    return { ok: false, path: cleaned, lines: [], error: 'Invalid relative file path.' };
  }
  const abs = resolve(root, cleaned);
  if (!abs.startsWith(root + '/') && abs !== root) {
    return { ok: false, path: cleaned, lines: [], error: 'Path escapes worktree root.' };
  }
  const res = await execGit(root, ['blame', '--line-porcelain', '--', cleaned]);
  if (res.exitCode !== 0) {
    return {
      ok: false,
      path: cleaned,
      lines: [],
      error: (res.stderr || 'File is untracked or has no commit history yet.').trim().slice(0, 200),
    };
  }
  const entries: BlameLineEntry[] = [];
  const commitMeta = new Map<string, { author: string; date: string; summary: string }>();
  const rawLines = res.stdout.split('\n');
  let curSha = '';
  let curLine = 0;
  let curAuthor = '';
  let curTime = 0;
  let curSummary = '';
  for (const row of rawLines) {
    const headerMatch = /^([0-9a-f]{40})\s+\d+\s+(\d+)/.exec(row);
    if (headerMatch) {
      curSha = headerMatch[1]!;
      curLine = Number(headerMatch[2]!);
      const cached = commitMeta.get(curSha);
      curAuthor = cached?.author ?? '';
      curSummary = cached?.summary ?? '';
      curTime = 0;
      continue;
    }
    if (row.startsWith('author ')) {
      curAuthor = row.slice('author '.length).trim();
    } else if (row.startsWith('author-time ')) {
      curTime = Number(row.slice('author-time '.length).trim()) || 0;
    } else if (row.startsWith('summary ')) {
      curSummary = row.slice('summary '.length).trim();
    } else if (row.startsWith('\t')) {
      const cached = commitMeta.get(curSha);
      const dateStr =
        cached?.date ??
        (curTime > 0 ? new Date(curTime * 1000).toISOString().slice(0, 10) : 'uncommitted');
      const author = curAuthor || cached?.author || 'Unknown';
      const summary = curSummary || cached?.summary || '';
      if (!cached && curSha) {
        commitMeta.set(curSha, { author, date: dateStr, summary });
      }
      entries.push({
        line: curLine,
        shortSha: curSha.startsWith('00000000') ? 'working' : curSha.slice(0, 7),
        author,
        date: dateStr,
        summary,
      });
    }
  }
  return { ok: true, path: cleaned, lines: entries };
}

export interface WorktreeBranchEntry {
  readonly name: string;
  readonly isCurrent: boolean;
  readonly isRemote: boolean;
  readonly shortSha: string;
  readonly subject: string;
}

export interface WorktreeStashEntry {
  readonly ref: string;
  readonly message: string;
  readonly relTime: string;
}

export interface WorktreeBranchStashSnapshot {
  readonly currentBranch: string;
  readonly baseBranch: string;
  readonly aheadBase: number;
  readonly behindBase: number;
  readonly branches: readonly WorktreeBranchEntry[];
  readonly stashes: readonly WorktreeStashEntry[];
}

export type WorktreeBranchStashOpKind =
  | 'list'
  | 'checkout'
  | 'create_branch'
  | 'stash_push'
  | 'stash_pop'
  | 'stash_drop'
  | 'stash_show'
  | 'rebase_base';

function isSafeBranchName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 120) return false;
  if (trimmed.startsWith('-') || trimmed.includes('..') || trimmed.includes('@{') || trimmed.includes('\\')) return false;
  return /^[a-zA-Z0-9._/-]+$/.test(trimmed);
}

function isSafeStashRef(ref: string): boolean {
  return /^stash@\{\d+\}$/.test(ref.trim());
}

/** Inspect current branch, drift behind/ahead of base branch, local+remote branches, and stash stack. */
export async function inspectWorktreeBranchStash(
  worktreePath: string,
  baseBranch = 'main',
): Promise<WorktreeBranchStashSnapshot> {
  const root = resolve(worktreePath);
  const safeBase = isSafeBranchName(baseBranch) ? baseBranch.trim() : 'main';
  if (!existsSync(root)) {
    return {
      currentBranch: '',
      baseBranch: safeBase,
      aheadBase: 0,
      behindBase: 0,
      branches: [],
      stashes: [],
    };
  }

  const [curRes, brRes, stashRes] = await Promise.all([
    execGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    execGit(root, [
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(HEAD)%09%(refname)%09%(refname:short)%09%(objectname:short)%09%(contents:subject)',
      'refs/heads',
      'refs/remotes',
    ]),
    execGit(root, ['stash', 'list', '--format=%gd%x09%gs%x09%cr']),
  ]);

  const currentBranch = curRes.exitCode === 0 ? curRes.stdout.trim() : '';
  const branches: WorktreeBranchEntry[] = [];
  if (brRes.exitCode === 0) {
    for (const line of brRes.stdout.split('\n')) {
      if (!line.trim()) continue;
      const [headMark = '', fullRef = '', shortName = '', shortSha = '', subject = ''] = line.split('\t');
      if (!shortName || fullRef.endsWith('/HEAD')) continue;
      const isRemote = fullRef.startsWith('refs/remotes/');
      branches.push({
        name: shortName,
        isCurrent: headMark.trim() === '*',
        isRemote,
        shortSha: shortSha.trim(),
        subject: subject.trim().slice(0, 120),
      });
    }
  }

  const stashes: WorktreeStashEntry[] = [];
  if (stashRes.exitCode === 0) {
    for (const line of stashRes.stdout.split('\n')) {
      if (!line.trim()) continue;
      const [ref = '', message = '', relTime = ''] = line.split('\t');
      if (!ref) continue;
      stashes.push({
        ref: ref.trim(),
        message: message.trim().slice(0, 140),
        relTime: relTime.trim(),
      });
    }
  }

  // Compute ahead/behind relative to origin/<base> if present, else local <base>
  let aheadBase = 0;
  let behindBase = 0;
  const candidateBaseRefs = [`origin/${safeBase}`, safeBase];
  for (const ref of candidateBaseRefs) {
    const revCheck = await execGit(root, ['rev-parse', '--verify', '--quiet', ref]);
    if (revCheck.exitCode !== 0) continue;
    const countRes = await execGit(root, ['rev-list', '--left-right', '--count', `${ref}...HEAD`]);
    if (countRes.exitCode === 0) {
      const [behindStr = '0', aheadStr = '0'] = countRes.stdout.trim().split(/\s+/);
      behindBase = Number.parseInt(behindStr, 10) || 0;
      aheadBase = Number.parseInt(aheadStr, 10) || 0;
    }
    break;
  }

  return {
    currentBranch,
    baseBranch: safeBase,
    aheadBase,
    behindBase,
    branches: branches.slice(0, 80),
    stashes: stashes.slice(0, 40),
  };
}

/** Run branch switch/create, stash push/pop/drop/show, or base-branch rebase inside a worktree. */
export async function runWorktreeBranchStashOp(
  worktreePath: string,
  input: {
    readonly op: WorktreeBranchStashOpKind;
    readonly branchName?: string;
    readonly baseBranch?: string;
    readonly stashRef?: string;
    readonly message?: string;
  },
): Promise<{
  readonly ok: boolean;
  readonly op: WorktreeBranchStashOpKind;
  readonly message: string;
  readonly diffPreview: string;
  readonly conflicts: readonly string[];
  readonly snapshot: WorktreeBranchStashSnapshot;
}> {
  const root = resolve(worktreePath);
  const baseBranch = input.baseBranch?.trim() || 'main';
  if (!existsSync(root)) {
    throw new Error('Worktree directory does not exist on disk.');
  }

  if (input.op === 'list') {
    const snapshot = await inspectWorktreeBranchStash(root, baseBranch);
    return {
      ok: true,
      op: 'list',
      message: `${snapshot.branches.length} branch(es) · ${snapshot.stashes.length} stash(es)`,
      diffPreview: '',
      conflicts: [],
      snapshot,
    };
  }

  if (input.op === 'checkout') {
    const raw = input.branchName?.trim() || '';
    if (!isSafeBranchName(raw)) {
      throw new Error(`Invalid branch name: "${raw}"`);
    }
    const target = raw.startsWith('origin/') ? raw.slice('origin/'.length) : raw;
    const res = await execGit(root, ['checkout', target]);
    const snapshot = await inspectWorktreeBranchStash(root, baseBranch);
    return {
      ok: res.exitCode === 0,
      op: 'checkout',
      message: res.exitCode === 0 ? `Switched to branch ${target}` : (res.stderr || res.stdout).trim().slice(0, 240),
      diffPreview: '',
      conflicts: [],
      snapshot,
    };
  }

  if (input.op === 'create_branch') {
    const raw = input.branchName?.trim() || '';
    if (!isSafeBranchName(raw)) {
      throw new Error(`Invalid branch name: "${raw}"`);
    }
    const res = await execGit(root, ['checkout', '-b', raw]);
    const snapshot = await inspectWorktreeBranchStash(root, baseBranch);
    return {
      ok: res.exitCode === 0,
      op: 'create_branch',
      message: res.exitCode === 0 ? `Created and switched to ${raw}` : (res.stderr || res.stdout).trim().slice(0, 240),
      diffPreview: '',
      conflicts: [],
      snapshot,
    };
  }

  if (input.op === 'stash_push') {
    const msg = (input.message?.trim() || 'taksal wip stash').slice(0, 120);
    const res = await execGit(root, ['stash', 'push', '-u', '-m', msg]);
    const snapshot = await inspectWorktreeBranchStash(root, baseBranch);
    return {
      ok: res.exitCode === 0,
      op: 'stash_push',
      message: res.exitCode === 0 ? (res.stdout.trim() || `Stashed WIP ("${msg}")`) : (res.stderr || res.stdout).trim().slice(0, 240),
      diffPreview: '',
      conflicts: [],
      snapshot,
    };
  }

  if (input.op === 'stash_pop') {
    const ref = input.stashRef?.trim() || 'stash@{0}';
    if (!isSafeStashRef(ref)) throw new Error(`Invalid stash ref: "${ref}"`);
    const res = await execGit(root, ['stash', 'pop', ref]);
    const snapshot = await inspectWorktreeBranchStash(root, baseBranch);
    return {
      ok: res.exitCode === 0,
      op: 'stash_pop',
      message: res.exitCode === 0 ? `Popped ${ref}` : (res.stderr || res.stdout).trim().slice(0, 240),
      diffPreview: '',
      conflicts: [],
      snapshot,
    };
  }

  if (input.op === 'stash_drop') {
    const ref = input.stashRef?.trim() || 'stash@{0}';
    if (!isSafeStashRef(ref)) throw new Error(`Invalid stash ref: "${ref}"`);
    const res = await execGit(root, ['stash', 'drop', ref]);
    const snapshot = await inspectWorktreeBranchStash(root, baseBranch);
    return {
      ok: res.exitCode === 0,
      op: 'stash_drop',
      message: res.exitCode === 0 ? `Dropped ${ref}` : (res.stderr || res.stdout).trim().slice(0, 240),
      diffPreview: '',
      conflicts: [],
      snapshot,
    };
  }

  if (input.op === 'stash_show') {
    const ref = input.stashRef?.trim() || 'stash@{0}';
    if (!isSafeStashRef(ref)) throw new Error(`Invalid stash ref: "${ref}"`);
    const res = await execGit(root, ['stash', 'show', '-p', ref]);
    const snapshot = await inspectWorktreeBranchStash(root, baseBranch);
    const rawDiff = res.exitCode === 0 ? res.stdout : res.stderr || '';
    return {
      ok: res.exitCode === 0,
      op: 'stash_show',
      message: res.exitCode === 0 ? `Loaded diff preview for ${ref}` : rawDiff.trim().slice(0, 200),
      diffPreview: rawDiff.slice(0, 16_000),
      conflicts: [],
      snapshot,
    };
  }

  // op === 'rebase_base'
  const safeBase = isSafeBranchName(baseBranch) ? baseBranch : 'main';
  let targetRef = safeBase;
  const originCheck = await execGit(root, ['rev-parse', '--verify', '--quiet', `origin/${safeBase}`]);
  if (originCheck.exitCode === 0) targetRef = `origin/${safeBase}`;

  const rebaseRes = await execGit(root, ['rebase', targetRef]);
  if (rebaseRes.exitCode === 0) {
    const snapshot = await inspectWorktreeBranchStash(root, safeBase);
    return {
      ok: true,
      op: 'rebase_base',
      message: `Rebased cleanly onto ${targetRef}.`,
      diffPreview: '',
      conflicts: [],
      snapshot,
    };
  }

  const conflictRes = await execGit(root, ['diff', '--name-only', '--diff-filter=U']);
  const conflicts =
    conflictRes.exitCode === 0
      ? conflictRes.stdout.split('\n').map((s) => s.trim()).filter(Boolean)
      : [];
  await execGit(root, ['rebase', '--abort']);
  const snapshot = await inspectWorktreeBranchStash(root, safeBase);
  return {
    ok: false,
    op: 'rebase_base',
    message:
      conflicts.length > 0
        ? `Rebase onto ${targetRef} hit ${conflicts.length} conflict(s) (${conflicts.slice(0, 4).join(', ')}). Rebase aborted safely so you can hand conflicts to the agent.`
        : (rebaseRes.stderr || rebaseRes.stdout).trim().slice(0, 240) || `Rebase onto ${targetRef} failed.`,
    diffPreview: '',
    conflicts,
    snapshot,
  };
}

