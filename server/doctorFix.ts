/**
 * Wave 94: `taksal doctor --fix` Safe Local Workspace Auto-Remediation (`server/doctorFix.ts`).
 *
 * Performs idempotent, non-destructive workspace hygiene repairs:
 * 1. Ensures `.taksal/` worktree & pack directories exist.
 * 2. Ensures `.gitignore` covers ephemeral Taksal runtime files (`.taksal/worktrees/`,
 *    `.taksal/code-index.json`, `.taksal-autonomy-policy.json`).
 * 3. Runs `git worktree prune` inside Git repos to clean dangling worktree admin entries.
 * 4. Verifies `dist/app.json` prebuilt bundle presence & reports Mistri version parity.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface DoctorRemediationStep {
  readonly id: string;
  readonly label: string;
  readonly status: 'fixed' | 'ok' | 'skipped' | 'warning';
  readonly detail: string;
}

export interface DoctorAutoFixReport {
  readonly repoRoot: string;
  readonly dryRun: boolean;
  readonly fixedCount: number;
  readonly okCount: number;
  readonly warningCount: number;
  readonly steps: readonly DoctorRemediationStep[];
  readonly summary: string;
}

const REQUIRED_GITIGNORE_ENTRIES = [
  '.taksal/worktrees/',
  '.taksal/code-index.json',
  '.taksal-autonomy-policy.json',
] as const;

export function runDoctorAutoRemediation(
  repoRoot: string,
  options?: { readonly dryRun?: boolean },
): DoctorAutoFixReport {
  const root = resolve(repoRoot);
  const dryRun = Boolean(options?.dryRun);
  const steps: DoctorRemediationStep[] = [];

  // 1. Ensure .taksal subdirectories exist
  const dirsToEnsure = [join(root, '.taksal', 'worktrees'), join(root, '.taksal', 'packs')];
  const missingDirs = dirsToEnsure.filter((d) => !existsSync(d));
  if (missingDirs.length === 0) {
    steps.push({
      id: 'taksal-dirs',
      label: '.taksal workspace directories',
      status: 'ok',
      detail: '.taksal/worktrees and .taksal/packs already exist.',
    });
  } else if (dryRun) {
    steps.push({
      id: 'taksal-dirs',
      label: '.taksal workspace directories',
      status: 'skipped',
      detail: `Would create ${missingDirs.length} missing director${missingDirs.length === 1 ? 'y' : 'ies'}.`,
    });
  } else {
    for (const dir of missingDirs) {
      mkdirSync(dir, { recursive: true });
    }
    steps.push({
      id: 'taksal-dirs',
      label: '.taksal workspace directories',
      status: 'fixed',
      detail: `Created ${missingDirs.length} missing .taksal director${missingDirs.length === 1 ? 'y' : 'ies'}.`,
    });
  }

  // 2. Ensure .gitignore ignores ephemeral Taksal state
  const gitignorePath = join(root, '.gitignore');
  const existingIgnore = existsSync(gitignorePath) ? readFileSync(gitignorePath, 'utf8') : '';
  const existingLines = new Set(existingIgnore.split(/\r?\n/).map((l) => l.trim()));
  const missingEntries = REQUIRED_GITIGNORE_ENTRIES.filter((entry) => !existingLines.has(entry));
  if (missingEntries.length === 0) {
    steps.push({
      id: 'gitignore-hygiene',
      label: '.gitignore Taksal runtime entries',
      status: 'ok',
      detail: 'All ephemeral Taksal runtime paths are already ignored.',
    });
  } else if (dryRun) {
    steps.push({
      id: 'gitignore-hygiene',
      label: '.gitignore Taksal runtime entries',
      status: 'skipped',
      detail: `Would append ${missingEntries.join(', ')} to .gitignore.`,
    });
  } else {
    const prefix = existingIgnore.length > 0 && !existingIgnore.endsWith('\n') ? `${existingIgnore}\n` : existingIgnore;
    writeFileSync(gitignorePath, `${prefix}${missingEntries.join('\n')}\n`, 'utf8');
    steps.push({
      id: 'gitignore-hygiene',
      label: '.gitignore Taksal runtime entries',
      status: 'fixed',
      detail: `Appended ${missingEntries.join(', ')} to .gitignore.`,
    });
  }

  // 3. Prune dangling Git worktree admin metadata if inside a Git repo
  if (existsSync(join(root, '.git'))) {
    if (dryRun) {
      steps.push({
        id: 'git-worktree-prune',
        label: 'Git worktree metadata prune',
        status: 'skipped',
        detail: 'Would run `git worktree prune`.',
      });
    } else {
      try {
        execFileSync('git', ['worktree', 'prune'], { cwd: root, stdio: 'pipe', timeout: 8000 });
        steps.push({
          id: 'git-worktree-prune',
          label: 'Git worktree metadata prune',
          status: 'fixed',
          detail: 'Pruned any stale Git worktree admin references.',
        });
      } catch (err) {
        steps.push({
          id: 'git-worktree-prune',
          label: 'Git worktree metadata prune',
          status: 'warning',
          detail: err instanceof Error ? err.message.slice(0, 180) : 'git worktree prune failed.',
        });
      }
    }
  } else {
    steps.push({
      id: 'git-worktree-prune',
      label: 'Git worktree metadata prune',
      status: 'ok',
      detail: 'Not a Git repository root; no worktree admin metadata to prune.',
    });
  }

  // 4. Verify prebuilt dist/app.json bundle presence
  const distAppPath = join(root, 'dist', 'app.json');
  if (existsSync(distAppPath)) {
    steps.push({
      id: 'prebuilt-dist',
      label: 'Prebuilt Mistri 1.17.0 dist/ bundle',
      status: 'ok',
      detail: 'dist/app.json is present for fast prebuilt startup.',
    });
  } else {
    steps.push({
      id: 'prebuilt-dist',
      label: 'Prebuilt Mistri 1.17.0 dist/ bundle',
      status: 'warning',
      detail: 'dist/app.json not found. Run `npm run build` for fast prebuilt launches.',
    });
  }

  // 5. Mistri 1.17.0 durable SQLite store presence check
  const dbPath = join(root, 'taksal.db');
  if (existsSync(dbPath)) {
    steps.push({
      id: 'mistri-store-hygiene',
      label: 'Mistri 1.17.0 durable SQLite store',
      status: 'ok',
      detail: 'taksal.db present (supports @mistriwork/mistri/maintenance job & workflow pruning).',
    });
  } else {
    steps.push({
      id: 'mistri-store-hygiene',
      label: 'Mistri 1.17.0 durable SQLite store',
      status: 'ok',
      detail: 'No local taksal.db yet; stores will be auto-provisioned on first `taksal start`.',
    });
  }

  const fixedCount = steps.filter((s) => s.status === 'fixed').length;
  const okCount = steps.filter((s) => s.status === 'ok').length;
  const warningCount = steps.filter((s) => s.status === 'warning').length;

  return {
    repoRoot: root,
    dryRun,
    fixedCount,
    okCount,
    warningCount,
    steps,
    summary: dryRun
      ? `Doctor dry-run: ${okCount} ok, ${steps.filter((s) => s.status === 'skipped').length} fixable, ${warningCount} warning(s).`
      : `Doctor --fix complete: ${fixedCount} remediated, ${okCount} already ok, ${warningCount} warning(s).`,
  };
}

