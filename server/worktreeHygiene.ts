/**
 * Stale Worktree & Disk Hygiene Sweeper (`server/worktreeHygiene.ts`).
 *
 * Scans Taksal worktrees on disk, measures reclaimable disk usage, detects merged
 * or clean-stale worktrees, and safely prunes ONLY clean/merged inactive worktrees
 * while never touching active, pinned, or dirty uncommitted worktrees.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { removeWorktree } from './worktree.ts';

const execFileAsync = promisify(execFile);

export interface WorktreeHygieneInput {
  readonly workspaceId: number;
  readonly name: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly worktreePath: string;
  readonly repoPath: string;
  readonly status: string;
  readonly isActiveSession: boolean;
  readonly hasPinnedSession: boolean;
}

export type WorktreeHygieneClass = 'safe_merged' | 'stale_clean' | 'dirty_keep' | 'active_keep' | 'missing_disk';

export interface WorktreeHygieneItem {
  readonly workspaceId: number;
  readonly name: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly worktreePath: string;
  readonly classification: WorktreeHygieneClass;
  readonly reason: string;
  readonly sizeBytes: number;
  readonly dirtyFiles: number;
  readonly mergedIntoBase: boolean;
  readonly canSweep: boolean;
}

export interface WorktreeHygieneReport {
  readonly scannedAt: string;
  readonly totalWorktrees: number;
  readonly totalBytes: number;
  readonly reclaimableCount: number;
  readonly reclaimableBytes: number;
  readonly items: readonly WorktreeHygieneItem[];
}

export async function measureDirectoryBytes(dirPath: string, maxEntries = 2500): Promise<number> {
  const root = resolve(dirPath);
  if (!existsSync(root)) return 0;
  let total = 0;
  let visited = 0;
  const stack: string[] = [root];

  while (stack.length > 0 && visited < maxEntries) {
    const current = stack.pop()!;
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      visited += 1;
      if (visited > maxEntries) break;
      const full = join(current, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        // Avoid traversing massive nested .git/objects or symlink loops infinitely while still counting node_modules top files
        if (ent.name === '.git') continue;
        stack.push(full);
      } else {
        try {
          const st = await lstat(full);
          total += st.size;
        } catch {
          // ignore unreadable entries
        }
      }
    }
  }
  return total;
}

async function isBranchMerged(repoPath: string, branch: string, baseBranch: string): Promise<boolean> {
  if (!existsSync(resolve(repoPath)) || !branch || branch === baseBranch) return false;
  try {
    const { stdout } = await execFileAsync('git', ['branch', '--merged', baseBranch, '--format=%(refname:short)'], {
      cwd: resolve(repoPath),
      timeout: 5000,
    });
    const merged = stdout
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    return merged.includes(branch);
  } catch {
    return false;
  }
}

async function countDirtyFiles(worktreePath: string): Promise<number> {
  if (!existsSync(resolve(worktreePath))) return 0;
  try {
    const { stdout } = await execFileAsync('git', ['status', '--porcelain'], {
      cwd: resolve(worktreePath),
      timeout: 5000,
    });
    return stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean).length;
  } catch {
    return 0;
  }
}

export async function inspectWorktreeHygiene(
  inputs: readonly WorktreeHygieneInput[],
): Promise<WorktreeHygieneReport> {
  const items: WorktreeHygieneItem[] = [];
  let totalBytes = 0;
  let reclaimableBytes = 0;
  let reclaimableCount = 0;

  for (const ws of inputs) {
    const root = resolve(ws.worktreePath);
    const repoRoot = resolve(ws.repoPath);
    const isMainRepoDir = root === repoRoot;

    if (!existsSync(root)) {
      items.push({
        workspaceId: ws.workspaceId,
        name: ws.name,
        branch: ws.branch,
        baseBranch: ws.baseBranch,
        worktreePath: ws.worktreePath,
        classification: 'missing_disk',
        reason: 'Directory already removed from disk.',
        sizeBytes: 0,
        dirtyFiles: 0,
        mergedIntoBase: false,
        canSweep: false,
      });
      continue;
    }

    const [sizeBytes, dirtyFiles, mergedIntoBase] = await Promise.all([
      measureDirectoryBytes(root),
      countDirtyFiles(root),
      isBranchMerged(ws.repoPath, ws.branch, ws.baseBranch),
    ]);
    totalBytes += sizeBytes;

    if (isMainRepoDir) {
      items.push({
        workspaceId: ws.workspaceId,
        name: ws.name,
        branch: ws.branch,
        baseBranch: ws.baseBranch,
        worktreePath: ws.worktreePath,
        classification: 'active_keep',
        reason: 'Primary repository checkout (never swept).',
        sizeBytes,
        dirtyFiles,
        mergedIntoBase,
        canSweep: false,
      });
      continue;
    }

    if (ws.isActiveSession || ws.hasPinnedSession || ws.status === 'running') {
      items.push({
        workspaceId: ws.workspaceId,
        name: ws.name,
        branch: ws.branch,
        baseBranch: ws.baseBranch,
        worktreePath: ws.worktreePath,
        classification: 'active_keep',
        reason: ws.hasPinnedSession ? 'Pinned session worktree.' : 'Active or running session.',
        sizeBytes,
        dirtyFiles,
        mergedIntoBase,
        canSweep: false,
      });
      continue;
    }

    if (dirtyFiles > 0) {
      items.push({
        workspaceId: ws.workspaceId,
        name: ws.name,
        branch: ws.branch,
        baseBranch: ws.baseBranch,
        worktreePath: ws.worktreePath,
        classification: 'dirty_keep',
        reason: `${dirtyFiles} uncommitted file(s) — commit or revert before sweeping.`,
        sizeBytes,
        dirtyFiles,
        mergedIntoBase,
        canSweep: false,
      });
      continue;
    }

    const classification: WorktreeHygieneClass = mergedIntoBase ? 'safe_merged' : 'stale_clean';
    const reason = mergedIntoBase
      ? `Branch merged into ${ws.baseBranch} and working tree is clean.`
      : ws.status === 'archived'
        ? 'Archived worktree with clean working tree.'
        : 'Inactive worktree with zero uncommitted changes.';

    reclaimableCount += 1;
    reclaimableBytes += sizeBytes;
    items.push({
      workspaceId: ws.workspaceId,
      name: ws.name,
      branch: ws.branch,
      baseBranch: ws.baseBranch,
      worktreePath: ws.worktreePath,
      classification,
      reason,
      sizeBytes,
      dirtyFiles: 0,
      mergedIntoBase,
      canSweep: true,
    });
  }

  return {
    scannedAt: new Date().toISOString(),
    totalWorktrees: items.length,
    totalBytes,
    reclaimableCount,
    reclaimableBytes,
    items,
  };
}

export async function sweepSafeWorktrees(
  inputs: readonly WorktreeHygieneInput[],
  selectedWorkspaceIds?: readonly number[],
): Promise<{
  readonly removedWorkspaceIds: readonly number[];
  readonly reclaimedBytes: number;
  readonly skippedCount: number;
  readonly report: WorktreeHygieneReport;
}> {
  const report = await inspectWorktreeHygiene(inputs);
  const selectedSet =
    selectedWorkspaceIds && selectedWorkspaceIds.length > 0 ? new Set(selectedWorkspaceIds) : null;
  const inputById = new Map(inputs.map((i) => [i.workspaceId, i]));

  const removedWorkspaceIds: number[] = [];
  let reclaimedBytes = 0;
  let skippedCount = 0;

  for (const item of report.items) {
    if (!item.canSweep) {
      skippedCount += 1;
      continue;
    }
    if (selectedSet && !selectedSet.has(item.workspaceId)) {
      skippedCount += 1;
      continue;
    }
    const input = inputById.get(item.workspaceId);
    if (!input) continue;
    try {
      await removeWorktree(input.repoPath, input.worktreePath);
      removedWorkspaceIds.push(item.workspaceId);
      reclaimedBytes += item.sizeBytes;
    } catch {
      skippedCount += 1;
    }
  }

  return {
    removedWorkspaceIds,
    reclaimedBytes,
    skippedCount,
    report,
  };
}
