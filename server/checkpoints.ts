/**
 * Per-Turn Worktree Checkpoints & 1-Click Rewind (`server/checkpoints.ts`).
 *
 * Captures lightweight, untracked-file-aware Git tree snapshots (`git write-tree` using a
 * temporary `GIT_INDEX_FILE`) before mutating agent turns and stores the metadata inside
 * the worktree's `.git/` directory so checkpoints never dirty `git status` or require a
 * database migration. Rewinding automatically creates a pre-rewind safety checkpoint so
 * every rewind is itself reversible.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface WorktreeCheckpoint {
  readonly id: string;
  readonly sessionId: number;
  readonly turnNumber: number;
  readonly label: string;
  readonly kind: 'turn' | 'pre_rewind' | 'manual';
  readonly treeOid: string;
  readonly headSha: string;
  readonly filesChanged: number;
  readonly createdAt: string;
}

export interface CheckpointRestoreResult {
  readonly ok: boolean;
  readonly checkpointId: string;
  readonly safetyCheckpointId: string | null;
  readonly restoredFiles: number;
  readonly removedFiles: number;
  readonly message: string;
}

const MAX_CHECKPOINTS_PER_SESSION = 30;

async function runGit(
  cwd: string,
  args: readonly string[],
  envExtra?: Record<string, string>,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', [...args], {
      cwd,
      env: envExtra ? { ...process.env, ...envExtra } : process.env,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number | string };
    return {
      stdout: typeof e.stdout === 'string' ? e.stdout : '',
      stderr: typeof e.stderr === 'string' ? e.stderr : String(err),
      exitCode: typeof e.code === 'number' ? e.code : 1,
    };
  }
}

/** Resolve the worktree's real git dir (handles both `.git/` directories and worktree `.git` pointer files). */
async function resolveWorktreeGitDir(worktreePath: string): Promise<string | null> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) return null;
  const res = await runGit(root, ['rev-parse', '--git-dir']);
  if (res.exitCode !== 0 || !res.stdout.trim()) return null;
  return resolve(root, res.stdout.trim());
}

async function checkpointStorePath(worktreePath: string, sessionId: number): Promise<string | null> {
  const gitDir = await resolveWorktreeGitDir(worktreePath);
  if (!gitDir) return null;
  const dir = join(gitDir, 'taksal-checkpoints');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return join(dir, `session-${Math.max(0, Math.floor(sessionId))}.json`);
}

function readCheckpointFile(filePath: string): WorktreeCheckpoint[] {
  if (!existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WorktreeCheckpoint =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as WorktreeCheckpoint).id === 'string' &&
        typeof (item as WorktreeCheckpoint).treeOid === 'string',
    );
  } catch {
    return [];
  }
}

function writeCheckpointFile(filePath: string, checkpoints: readonly WorktreeCheckpoint[]): void {
  const trimmed = checkpoints.slice(-MAX_CHECKPOINTS_PER_SESSION);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(trimmed, null, 2), 'utf8');
}

/**
 * Snapshot the entire working tree (tracked + untracked non-ignored files) into a Git tree
 * object using a temporary `GIT_INDEX_FILE` so the real Git index is never touched.
 */
async function writeWorktreeSnapshotTree(worktreePath: string): Promise<{
  readonly treeOid: string;
  readonly headSha: string;
  readonly filesChanged: number;
} | null> {
  const root = resolve(worktreePath);
  if (!existsSync(root)) return null;

  const headRes = await runGit(root, ['rev-parse', '--short', 'HEAD']);
  const headSha = headRes.exitCode === 0 ? headRes.stdout.trim() : 'unborn';
  const statusRes = await runGit(root, ['status', '--porcelain']);
  const filesChanged =
    statusRes.exitCode === 0
      ? statusRes.stdout.split('\n').map((l) => l.trim()).filter(Boolean).length
      : 0;

  const tempIndex = join(
    tmpdir(),
    `taksal-idx-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    const env = { GIT_INDEX_FILE: tempIndex };
    // Populate temp index from HEAD if present, then add all working tree files (including untracked non-ignored)
    if (headRes.exitCode === 0) {
      await runGit(root, ['read-tree', 'HEAD'], env);
    }
    const addRes = await runGit(root, ['add', '-A'], env);
    if (addRes.exitCode !== 0) return null;
    const treeRes = await runGit(root, ['write-tree'], env);
    if (treeRes.exitCode !== 0 || !treeRes.stdout.trim()) return null;
    return {
      treeOid: treeRes.stdout.trim(),
      headSha,
      filesChanged,
    };
  } finally {
    try {
      if (existsSync(tempIndex)) unlinkSync(tempIndex);
    } catch {
      // ignore cleanup errors
    }
  }
}

/** Capture and persist a per-turn worktree checkpoint inside `.git/taksal-checkpoints/`. */
export async function captureWorktreeCheckpoint(options: {
  readonly worktreePath: string;
  readonly sessionId: number;
  readonly turnNumber: number;
  readonly label: string;
  readonly kind?: WorktreeCheckpoint['kind'];
  readonly createdAt?: string;
}): Promise<WorktreeCheckpoint | null> {
  const storePath = await checkpointStorePath(options.worktreePath, options.sessionId);
  if (!storePath) return null;
  const snap = await writeWorktreeSnapshotTree(options.worktreePath);
  if (!snap) return null;

  const existing = readCheckpointFile(storePath);
  const checkpoint: WorktreeCheckpoint = {
    id: `cp-${options.sessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sessionId: options.sessionId,
    turnNumber: options.turnNumber,
    label: options.label.replace(/\s+/g, ' ').trim().slice(0, 96) || `Turn #${options.turnNumber}`,
    kind: options.kind ?? 'turn',
    treeOid: snap.treeOid,
    headSha: snap.headSha,
    filesChanged: snap.filesChanged,
    createdAt: options.createdAt ?? new Date().toISOString(),
  };

  writeCheckpointFile(storePath, [...existing, checkpoint]);
  return checkpoint;
}

/** List persisted worktree checkpoints for a session (newest first). */
export async function listWorktreeCheckpoints(
  worktreePath: string,
  sessionId: number,
): Promise<WorktreeCheckpoint[]> {
  const storePath = await checkpointStorePath(worktreePath, sessionId);
  if (!storePath) return [];
  return readCheckpointFile(storePath).reverse();
}

/**
 * Restore the worktree's files on disk to the exact snapshot captured in `checkpointId`.
 * Automatically captures a `pre_rewind` safety checkpoint first so every rewind can be undone.
 */
export async function restoreWorktreeCheckpoint(options: {
  readonly worktreePath: string;
  readonly sessionId: number;
  readonly checkpointId: string;
}): Promise<CheckpointRestoreResult> {
  const root = resolve(options.worktreePath);
  const storePath = await checkpointStorePath(root, options.sessionId);
  if (!storePath) {
    return {
      ok: false,
      checkpointId: options.checkpointId,
      safetyCheckpointId: null,
      restoredFiles: 0,
      removedFiles: 0,
      message: 'Worktree is not a valid Git directory.',
    };
  }

  const all = readCheckpointFile(storePath);
  const target = all.find((c) => c.id === options.checkpointId);
  if (!target) {
    return {
      ok: false,
      checkpointId: options.checkpointId,
      safetyCheckpointId: null,
      restoredFiles: 0,
      removedFiles: 0,
      message: `Checkpoint "${options.checkpointId}" was not found.`,
    };
  }

  // Verify the Git tree object still exists in the object database
  const verifyRes = await runGit(root, ['cat-file', '-t', target.treeOid]);
  if (verifyRes.exitCode !== 0 || verifyRes.stdout.trim() !== 'tree') {
    return {
      ok: false,
      checkpointId: target.id,
      safetyCheckpointId: null,
      restoredFiles: 0,
      removedFiles: 0,
      message: `Git snapshot tree ${target.treeOid.slice(0, 7)} is no longer available.`,
    };
  }

  // Save a pre-rewind safety checkpoint so the user can always undo the rewind
  const safety = await captureWorktreeCheckpoint({
    worktreePath: root,
    sessionId: options.sessionId,
    turnNumber: target.turnNumber,
    label: `Pre-rewind backup (before restoring "${target.label.slice(0, 48)}")`,
    kind: 'pre_rewind',
  });

  // List files in the target snapshot tree vs files currently present in working tree
  const [targetListRes, currentListRes] = await Promise.all([
    runGit(root, ['ls-tree', '-r', '--name-only', '-z', target.treeOid]),
    runGit(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']),
  ]);

  const targetFiles = new Set(
    targetListRes.stdout.split('\0').map((s) => s.trim()).filter(Boolean),
  );
  const currentFiles = currentListRes.stdout.split('\0').map((s) => s.trim()).filter(Boolean);

  // Remove any files created after the checkpoint that do not exist in targetFiles
  let removedFiles = 0;
  for (const rel of currentFiles) {
    if (targetFiles.has(rel)) continue;
    if (rel.startsWith('/') || rel.includes('..') || rel.startsWith('.git/') || rel === '.git') continue;
    const full = resolve(root, rel);
    if (full !== root && full.startsWith(`${root}/`) && existsSync(full)) {
      rmSync(full, { force: true });
      removedFiles += 1;
    }
  }

  // Restore all files from the target snapshot tree onto disk using a temporary index
  const tempIndex = join(
    tmpdir(),
    `taksal-restore-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    const env = { GIT_INDEX_FILE: tempIndex };
    const readRes = await runGit(root, ['read-tree', target.treeOid], env);
    if (readRes.exitCode !== 0) {
      return {
        ok: false,
        checkpointId: target.id,
        safetyCheckpointId: safety?.id ?? null,
        restoredFiles: 0,
        removedFiles,
        message: `Could not read snapshot tree: ${readRes.stderr.slice(0, 160)}`,
      };
    }
    const checkoutRes = await runGit(root, ['checkout-index', '-a', '-f'], env);
    if (checkoutRes.exitCode !== 0) {
      return {
        ok: false,
        checkpointId: target.id,
        safetyCheckpointId: safety?.id ?? null,
        restoredFiles: 0,
        removedFiles,
        message: `Could not restore files: ${checkoutRes.stderr.slice(0, 160)}`,
      };
    }
  } finally {
    try {
      if (existsSync(tempIndex)) unlinkSync(tempIndex);
    } catch {
      // ignore
    }
  }

  // Reset the real staging index to HEAD so `git diff` cleanly shows the restored working state
  await runGit(root, ['reset', '--mixed', 'HEAD']);

  return {
    ok: true,
    checkpointId: target.id,
    safetyCheckpointId: safety?.id ?? null,
    restoredFiles: targetFiles.size,
    removedFiles,
    message: `Rewound worktree to "${target.label}" (${target.treeOid.slice(0, 7)}, ${targetFiles.size} file(s) synced, ${removedFiles} newer file(s) removed).`,
  };
}

export interface WorktreeCheckpointDiffResult {
  readonly ok: boolean;
  readonly checkpointId: string;
  readonly prevCheckpointId: string | null;
  readonly undoCheckpointId: string;
  readonly label: string;
  readonly files: readonly string[];
  readonly insertions: number;
  readonly deletions: number;
  readonly patch: string;
  readonly summary: string;
}

/**
 * Inspect the exact file diff scoped to a single turn checkpoint relative to the
 * immediately preceding checkpoint (or HEAD for the first turn), plus the safe
 * undo target checkpoint ID for 1-click Undo This Turn.
 */
export async function inspectWorktreeCheckpointDiff(options: {
  readonly worktreePath: string;
  readonly sessionId: number;
  readonly checkpointId: string;
}): Promise<WorktreeCheckpointDiffResult> {
  const root = resolve(options.worktreePath);
  const storePath = await checkpointStorePath(root, options.sessionId);
  if (!storePath) {
    return {
      ok: false,
      checkpointId: options.checkpointId,
      prevCheckpointId: null,
      undoCheckpointId: options.checkpointId,
      label: '',
      files: [],
      insertions: 0,
      deletions: 0,
      patch: '',
      summary: 'Worktree is not a valid Git directory.',
    };
  }

  const all = readCheckpointFile(storePath);
  const idx = all.findIndex((c) => c.id === options.checkpointId);
  if (idx < 0) {
    return {
      ok: false,
      checkpointId: options.checkpointId,
      prevCheckpointId: null,
      undoCheckpointId: options.checkpointId,
      label: '',
      files: [],
      insertions: 0,
      deletions: 0,
      patch: '',
      summary: `Checkpoint "${options.checkpointId}" was not found.`,
    };
  }

  const target = all[idx]!;
  // Find the next chronological checkpoint (or current working tree) vs this turn snapshot.
  // Because Taksal captures a snapshot right before each turn begins, comparing target -> nextCp
  // (or target -> working tree if latest) shows the exact changes introduced during that turn!
  const nextCp = all.slice(idx + 1).find((c) => c.kind === 'turn') ?? null;
  const prevCp = [...all.slice(0, idx)].reverse().find((c) => c.kind === 'turn') ?? null;

  let diffArgs: string[];
  let numstatArgs: string[];
  let scopeNote: string;

  if (nextCp) {
    diffArgs = ['diff', target.treeOid, nextCp.treeOid];
    numstatArgs = ['diff', '--numstat', target.treeOid, nextCp.treeOid];
    scopeNote = `Turn #${target.turnNumber} delta (${target.treeOid.slice(0, 7)} → ${nextCp.treeOid.slice(0, 7)})`;
  } else {
    // Latest turn: compare pre-turn snapshot tree against current worktree state
    const currentSnap = await writeWorktreeSnapshotTree(root);
    if (currentSnap && currentSnap.treeOid !== target.treeOid) {
      diffArgs = ['diff', target.treeOid, currentSnap.treeOid];
      numstatArgs = ['diff', '--numstat', target.treeOid, currentSnap.treeOid];
      scopeNote = `Turn #${target.turnNumber} delta (${target.treeOid.slice(0, 7)} → working tree)`;
    } else if (prevCp) {
      diffArgs = ['diff', prevCp.treeOid, target.treeOid];
      numstatArgs = ['diff', '--numstat', prevCp.treeOid, target.treeOid];
      scopeNote = `Snapshot delta (${prevCp.treeOid.slice(0, 7)} → ${target.treeOid.slice(0, 7)})`;
    } else {
      diffArgs = ['diff', target.headSha, target.treeOid];
      numstatArgs = ['diff', '--numstat', target.headSha, target.treeOid];
      scopeNote = `Snapshot vs HEAD (${target.headSha.slice(0, 7)} → ${target.treeOid.slice(0, 7)})`;
    }
  }

  const [patchRes, statRes] = await Promise.all([
    runGit(root, diffArgs),
    runGit(root, numstatArgs),
  ]);

  const files: string[] = [];
  let insertions = 0;
  let deletions = 0;
  if (statRes.exitCode === 0) {
    for (const line of statRes.stdout.split('\n')) {
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const ins = Number.parseInt(parts[0]!, 10);
      const del = Number.parseInt(parts[1]!, 10);
      const file = parts.slice(2).join('\t').trim();
      if (Number.isFinite(ins)) insertions += ins;
      if (Number.isFinite(del)) deletions += del;
      if (file) files.push(file);
    }
  }

  const rawPatch = patchRes.exitCode === 0 ? patchRes.stdout : '';
  const patch = rawPatch.length > 24_000 ? `${rawPatch.slice(0, 24_000)}\n... (diff truncated at 24 KB)` : rawPatch;

  return {
    ok: true,
    checkpointId: target.id,
    prevCheckpointId: prevCp?.id ?? null,
    undoCheckpointId: target.id,
    label: target.label,
    files,
    insertions,
    deletions,
    patch,
    summary:
      files.length > 0
        ? `${scopeNote} · ${files.length} file(s), +${insertions}/-${deletions}`
        : `${scopeNote} · No file delta recorded for this turn.`,
  };
}

export interface InterruptedStepSnapshot {
  readonly sessionId: number;
  readonly prompt: string;
  readonly stepNumber: number;
  readonly toolCallsCount: number;
  readonly lastTool: string | null;
  readonly reason: 'in_flight' | 'cancelled' | 'budget_cap' | 'error';
  readonly savedAt: string;
}

async function stepSnapshotPath(worktreePath: string, sessionId: number): Promise<string | null> {
  const gitDir = await resolveWorktreeGitDir(worktreePath);
  if (!gitDir) return null;
  const dir = join(gitDir, 'taksal-checkpoints');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return join(dir, `step-session-${Math.max(0, Math.floor(sessionId))}.json`);
}

/** Persist a lightweight Mistri 1.6.0 onStepCheckpoint recovery marker inside `.git/taksal-checkpoints/`. */
export async function saveInterruptedStepSnapshot(
  worktreePath: string,
  snapshot: InterruptedStepSnapshot,
): Promise<boolean> {
  const path = await stepSnapshotPath(worktreePath, snapshot.sessionId);
  if (!path) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(snapshot, null, 2), 'utf8');
  return true;
}

/** Load the latest persisted interrupted step snapshot for a session, if present. */
export async function loadInterruptedStepSnapshot(
  worktreePath: string,
  sessionId: number,
): Promise<InterruptedStepSnapshot | null> {
  const path = await stepSnapshotPath(worktreePath, sessionId);
  if (!path || !existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<InterruptedStepSnapshot>;
    if (!parsed || typeof parsed.prompt !== 'string' || typeof parsed.stepNumber !== 'number') {
      return null;
    }
    return {
      sessionId: typeof parsed.sessionId === 'number' ? parsed.sessionId : sessionId,
      prompt: parsed.prompt,
      stepNumber: parsed.stepNumber,
      toolCallsCount: typeof parsed.toolCallsCount === 'number' ? parsed.toolCallsCount : 0,
      lastTool: typeof parsed.lastTool === 'string' ? parsed.lastTool : null,
      reason:
        parsed.reason === 'cancelled' || parsed.reason === 'budget_cap' || parsed.reason === 'error'
          ? parsed.reason
          : 'in_flight',
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/** Clear the persisted step snapshot once a turn finishes cleanly. */
export async function clearInterruptedStepSnapshot(worktreePath: string, sessionId: number): Promise<void> {
  const path = await stepSnapshotPath(worktreePath, sessionId);
  if (!path || !existsSync(path)) return;
  try {
    unlinkSync(path);
  } catch {
    // ignore cleanup races
  }
}
