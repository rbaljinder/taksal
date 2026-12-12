/**
 * Agent-to-Agent Mesh Mailbox, Advisory Hotspot File Locking & Sequential Merge Queue (`server/agentMesh.ts`).
 *
 * Wave 61: Closes the multi-agent coordination gap vs. Claude Code Agent Teams and Augment Intent:
 * 1. Advisory Hotspot File Leases (`.taksal/locks.json`): prevents parallel agents from colliding
 *    on shared registries (`app.ts`, `commands.ts`, `package.json`) upfront instead of at merge time.
 * 2. Peer-to-Peer Agent Mailbox (`.taksal/mailbox.json`): typed direct & broadcast messages
 *    (`contract_update`, `lease_request`, `handoff`, `review_note`, `info`) automatically surfaced
 *    to peer sessions on `beforeTurn` and via `send_agent_message` / `read_agent_mailbox` tools.
 * 3. Sequential Verified Merge Queue (`.taksal/merge-queue.json`): FIFO branch queue with
 *    `git merge-tree` dry-run conflict detection and optional post-merge test gating.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runWorktreeTests } from './testRunner.ts';

export interface FileLeaseEntry {
  readonly filePath: string;
  readonly sessionId: number;
  readonly agentLabel: string;
  readonly branch: string;
  readonly reason: string;
  readonly acquiredAt: string;
  readonly expiresAt: string;
}

export type MailboxMessageKind =
  | 'contract_update'
  | 'lease_request'
  | 'handoff'
  | 'review_note'
  | 'info';

export interface AgentMailboxMessage {
  readonly id: string;
  readonly fromSessionId: number;
  readonly fromLabel: string;
  readonly toSessionId: number | 'all';
  readonly kind: MailboxMessageKind;
  readonly subject: string;
  readonly body: string;
  readonly files: readonly string[];
  readonly readBy: readonly number[];
  readonly createdAt: string;
}

export type MergeQueueStatus =
  | 'queued'
  | 'ready'
  | 'conflict'
  | 'merged'
  | 'test_failed';

export interface MergeQueueEntry {
  readonly id: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly title: string;
  readonly sessionId?: number;
  readonly workspaceId?: number;
  readonly runTests: boolean;
  readonly status: MergeQueueStatus;
  readonly conflictFiles: readonly string[];
  readonly summary?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-ant-[a-zA-Z0-9_-]{12,}/g,
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /ghp_[a-zA-Z0-9]{20,}/g,
  /github_pat_[a-zA-Z0-9_]{20,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
];

function redactMeshText(text: string): string {
  let out = text;
  for (const rx of SECRET_PATTERNS) {
    out = out.replace(rx, '[REDACTED]');
  }
  return out;
}

function normalizeRelPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .slice(0, 260);
}

function taksalFilePath(repoRoot: string, filename: string): { readonly dir: string; readonly abs: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, filename);
  if (!abs.startsWith(`${root}/`)) {
    throw new Error(`Mesh state path escapes repository root: ${filename}`);
  }
  return { dir, abs };
}

function readJsonArray<T>(abs: string): T[] {
  if (!existsSync(abs)) return [];
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonArray(dir: string, abs: string, data: readonly unknown[]): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

// ============================================================================
// 1. Advisory Hotspot File Leases (`.taksal/locks.json`)
// ============================================================================

export function listActiveFileLeases(repoRoot: string, nowMs = Date.now()): readonly FileLeaseEntry[] {
  const { abs } = taksalFilePath(repoRoot, 'locks.json');
  const all = readJsonArray<FileLeaseEntry>(abs);
  return all.filter((entry) => {
    const exp = Date.parse(entry.expiresAt);
    return Number.isFinite(exp) && exp > nowMs && Boolean(entry.filePath);
  });
}

export function checkFileLeaseConflict(
  repoRoot: string,
  rawFilePath: string,
  sessionId: number,
  nowMs = Date.now(),
): { readonly blocked: boolean; readonly holder?: FileLeaseEntry } {
  const target = normalizeRelPath(rawFilePath);
  if (!target) return { blocked: false };
  const active = listActiveFileLeases(repoRoot, nowMs);
  const holder = active.find((l) => l.filePath === target && l.sessionId !== sessionId);
  if (holder) {
    return { blocked: true, holder };
  }
  return { blocked: false };
}

export function acquireFileLease(
  repoRoot: string,
  input: {
    readonly filePath: string;
    readonly sessionId: number;
    readonly agentLabel?: string;
    readonly branch?: string;
    readonly reason?: string;
    readonly ttlMinutes?: number;
    readonly nowMs?: number;
  },
):
  | { readonly ok: true; readonly lease: FileLeaseEntry; readonly leases: readonly FileLeaseEntry[] }
  | { readonly ok: false; readonly conflict: FileLeaseEntry; readonly leases: readonly FileLeaseEntry[] } {
  const filePath = normalizeRelPath(input.filePath);
  if (!filePath || filePath.includes('..')) {
    throw new Error('Invalid relative filePath for lease.');
  }
  const nowMs = input.nowMs ?? Date.now();
  const ttlMin = Math.max(1, Math.min(180, Math.floor(input.ttlMinutes ?? 20)));
  const active = [...listActiveFileLeases(repoRoot, nowMs)];
  const conflict = active.find((l) => l.filePath === filePath && l.sessionId !== input.sessionId);
  if (conflict) {
    return { ok: false, conflict, leases: active };
  }

  const lease: FileLeaseEntry = {
    filePath,
    sessionId: input.sessionId,
    agentLabel: (input.agentLabel?.trim() || `session-${input.sessionId}`).slice(0, 64),
    branch: (input.branch?.trim() || 'worktree').slice(0, 80),
    reason: redactMeshText((input.reason?.trim() || 'Editing hotspot file').slice(0, 200)),
    acquiredAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + ttlMin * 60_000).toISOString(),
  };

  const next = [...active.filter((l) => l.filePath !== filePath), lease];
  const { dir, abs } = taksalFilePath(repoRoot, 'locks.json');
  writeJsonArray(dir, abs, next);
  return { ok: true, lease, leases: next };
}

export function releaseFileLease(
  repoRoot: string,
  input: { readonly filePath: string; readonly sessionId?: number },
): { readonly released: boolean; readonly leases: readonly FileLeaseEntry[] } {
  const filePath = normalizeRelPath(input.filePath);
  const active = listActiveFileLeases(repoRoot);
  const next = active.filter((l) => {
    if (l.filePath !== filePath) return true;
    if (input.sessionId != null && l.sessionId !== input.sessionId) return true;
    return false;
  });
  const released = next.length !== active.length;
  const { dir, abs } = taksalFilePath(repoRoot, 'locks.json');
  writeJsonArray(dir, abs, next);
  return { released, leases: next };
}

export function releaseAllSessionLeases(repoRoot: string, sessionId: number): number {
  const active = listActiveFileLeases(repoRoot);
  const next = active.filter((l) => l.sessionId !== sessionId);
  const released = active.length - next.length;
  if (released > 0) {
    const { dir, abs } = taksalFilePath(repoRoot, 'locks.json');
    writeJsonArray(dir, abs, next);
  }
  return released;
}

// ============================================================================
// 2. Peer-to-Peer Agent Mesh Mailbox (`.taksal/mailbox.json`)
// ============================================================================

const VALID_KINDS = new Set<MailboxMessageKind>([
  'contract_update',
  'lease_request',
  'handoff',
  'review_note',
  'info',
]);

export function postAgentMailboxMessage(
  repoRoot: string,
  input: {
    readonly fromSessionId: number;
    readonly fromLabel?: string;
    readonly toSessionId: number | 'all';
    readonly kind?: MailboxMessageKind;
    readonly subject: string;
    readonly body: string;
    readonly files?: readonly string[];
  },
): { readonly message: AgentMailboxMessage; readonly messages: readonly AgentMailboxMessage[] } {
  const { dir, abs } = taksalFilePath(repoRoot, 'mailbox.json');
  const existing = readJsonArray<AgentMailboxMessage>(abs);
  const kind: MailboxMessageKind = input.kind && VALID_KINDS.has(input.kind) ? input.kind : 'info';
  const subject = redactMeshText(input.subject.trim()).slice(0, 140);
  const body = redactMeshText(input.body.trim()).slice(0, 2000);
  if (!subject || !body) {
    throw new Error('Mailbox message requires both subject and body.');
  }
  const files = (input.files ?? [])
    .map((f) => normalizeRelPath(f))
    .filter(Boolean)
    .slice(0, 12);

  const msg: AgentMailboxMessage = {
    id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    fromSessionId: input.fromSessionId,
    fromLabel: (input.fromLabel?.trim() || `session-${input.fromSessionId}`).slice(0, 64),
    toSessionId: input.toSessionId,
    kind,
    subject,
    body,
    files,
    readBy: [input.fromSessionId],
    createdAt: new Date().toISOString(),
  };

  const next = [...existing, msg].slice(-120);
  writeJsonArray(dir, abs, next);
  return { message: msg, messages: next };
}

export function readAgentMailbox(
  repoRoot: string,
  options?: {
    readonly sessionId?: number;
    readonly unreadOnly?: boolean;
    readonly limit?: number;
  },
): readonly AgentMailboxMessage[] {
  const { abs } = taksalFilePath(repoRoot, 'mailbox.json');
  const all = readJsonArray<AgentMailboxMessage>(abs);
  const limit = Math.max(1, Math.min(80, options?.limit ?? 40));

  let filtered = all;
  if (options?.sessionId != null) {
    const sid = options.sessionId;
    filtered = filtered.filter(
      (m) => m.toSessionId === 'all' || m.toSessionId === sid || m.fromSessionId === sid,
    );
    if (options.unreadOnly) {
      filtered = filtered.filter(
        (m) => m.fromSessionId !== sid && !m.readBy.includes(sid),
      );
    }
  }
  return filtered.slice(-limit).reverse();
}

export function acknowledgeMailboxMessage(
  repoRoot: string,
  messageId: string,
  sessionId: number,
): readonly AgentMailboxMessage[] {
  const { dir, abs } = taksalFilePath(repoRoot, 'mailbox.json');
  const all = readJsonArray<AgentMailboxMessage>(abs);
  const next = all.map((m) => {
    if (m.id !== messageId) return m;
    if (m.readBy.includes(sessionId)) return m;
    return { ...m, readBy: [...m.readBy, sessionId] };
  });
  writeJsonArray(dir, abs, next);
  return next.slice(-40).reverse();
}

// ============================================================================
// 3. Sequential Verified Merge Queue (`.taksal/merge-queue.json`)
// ============================================================================

function sanitizeBranchRef(raw: string): string {
  const clean = raw.trim();
  if (!clean || !/^[a-zA-Z0-9._/-]{1,120}$/.test(clean) || clean.startsWith('-') || clean.includes('..')) {
    throw new Error(`Invalid Git branch reference: "${raw}"`);
  }
  return clean;
}

export function listMergeQueue(repoRoot: string): readonly MergeQueueEntry[] {
  const { abs } = taksalFilePath(repoRoot, 'merge-queue.json');
  return readJsonArray<MergeQueueEntry>(abs);
}

export function enqueueMergeBranch(
  repoRoot: string,
  input: {
    readonly branch: string;
    readonly baseBranch?: string;
    readonly title?: string;
    readonly sessionId?: number;
    readonly workspaceId?: number;
    readonly runTests?: boolean;
  },
): { readonly entry: MergeQueueEntry; readonly queue: readonly MergeQueueEntry[] } {
  const branch = sanitizeBranchRef(input.branch);
  const baseBranch = sanitizeBranchRef(input.baseBranch || 'main');
  const { dir, abs } = taksalFilePath(repoRoot, 'merge-queue.json');
  const existing = readJsonArray<MergeQueueEntry>(abs);
  const now = new Date().toISOString();

  const entry: MergeQueueEntry = {
    id: `mq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    branch,
    baseBranch,
    title: (input.title?.trim() || `Merge ${branch} → ${baseBranch}`).slice(0, 120),
    sessionId: input.sessionId,
    workspaceId: input.workspaceId,
    runTests: input.runTests !== false,
    status: 'queued',
    conflictFiles: [],
    createdAt: now,
    updatedAt: now,
  };

  // Deduplicate active entries for the same branch
  const next = [...existing.filter((e) => e.branch !== branch || e.status === 'merged'), entry].slice(-40);
  writeJsonArray(dir, abs, next);
  return { entry, queue: next };
}

export function removeMergeQueueEntry(repoRoot: string, id: string): readonly MergeQueueEntry[] {
  const { dir, abs } = taksalFilePath(repoRoot, 'merge-queue.json');
  const next = readJsonArray<MergeQueueEntry>(abs).filter((e) => e.id !== id);
  writeJsonArray(dir, abs, next);
  return next;
}

function probeMergeTree(repoRoot: string, baseBranch: string, headBranch: string): {
  readonly clean: boolean;
  readonly conflictFiles: readonly string[];
  readonly detail: string;
} {
  try {
    execFileSync('git', ['merge-tree', '--write-tree', baseBranch, headBranch], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { clean: true, conflictFiles: [], detail: `Clean merge preview (${headBranch} → ${baseBranch}).` };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const combined = `${e.stdout ?? ''}\n${e.stderr ?? ''}`;
    const conflictFiles: string[] = [];
    for (const line of combined.split(/\r?\n/)) {
      const m = /CONFLICT\s*\([^)]+\):\s*Merge conflict in\s+(.+)$/i.exec(line.trim());
      if (m?.[1]) conflictFiles.push(m[1].trim());
    }
    return {
      clean: false,
      conflictFiles: [...new Set(conflictFiles)],
      detail:
        conflictFiles.length > 0
          ? `Merge conflict in ${conflictFiles.join(', ')}`
          : (e.stderr?.trim() || e.message || 'Merge probe failed').slice(0, 240),
    };
  }
}

/**
 * Process queued branches strictly one at a time in FIFO order.
 * - `dryRun: true`: probes every queued branch via `git merge-tree --write-tree` without touching HEAD.
 * - `dryRun: false`: merges each clean branch into `baseBranch`, runs optional worktree tests, and
 *   resets cleanly if tests fail so `baseBranch` stays green.
 */
export async function runSequentialMergeQueue(
  repoRoot: string,
  options?: {
    readonly dryRun?: boolean;
    readonly maxItems?: number;
    readonly testCommandOverride?: string;
  },
): Promise<{
  readonly dryRun: boolean;
  readonly processed: number;
  readonly mergedCount: number;
  readonly conflictCount: number;
  readonly queue: readonly MergeQueueEntry[];
  readonly message: string;
}> {
  const root = resolve(repoRoot);
  const dryRun = options?.dryRun !== false;
  const maxItems = Math.max(1, Math.min(20, options?.maxItems ?? 10));
  const { dir, abs } = taksalFilePath(root, 'merge-queue.json');
  const queue = [...readJsonArray<MergeQueueEntry>(abs)];

  let processed = 0;
  let mergedCount = 0;
  let conflictCount = 0;

  for (let i = 0; i < queue.length && processed < maxItems; i += 1) {
    const item = queue[i]!;
    if (item.status !== 'queued' && item.status !== 'ready') continue;
    processed += 1;

    const probe = probeMergeTree(root, item.baseBranch, item.branch);
    const now = new Date().toISOString();

    if (!probe.clean) {
      conflictCount += 1;
      queue[i] = {
        ...item,
        status: 'conflict',
        conflictFiles: probe.conflictFiles,
        summary: probe.detail,
        updatedAt: now,
      };
      continue;
    }

    if (dryRun) {
      queue[i] = {
        ...item,
        status: 'ready',
        conflictFiles: [],
        summary: probe.detail,
        updatedAt: now,
      };
      continue;
    }

    // Live sequential merge on baseBranch with automatic rollback if verification tests fail.
    let preMergeSha = '';
    try {
      execFileSync('git', ['checkout', item.baseBranch], { cwd: root, stdio: 'pipe' });
      preMergeSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
      execFileSync('git', ['merge', '--no-ff', '-m', `Merge ${item.branch} via Taksal Merge Queue`, item.branch], {
        cwd: root,
        stdio: 'pipe',
      });

      if (item.runTests) {
        const testRes = await runWorktreeTests(root, {
          timeoutMs: 90_000,
        });
        if (!testRes.ok) {
          if (preMergeSha) {
            execFileSync('git', ['reset', '--hard', preMergeSha], { cwd: root, stdio: 'pipe' });
          }
          queue[i] = {
            ...item,
            status: 'test_failed',
            conflictFiles: [],
            summary: `Rolled back merge: tests failed (exit ${testRes.exitCode}).`,
            updatedAt: new Date().toISOString(),
          };
          continue;
        }
      }

      mergedCount += 1;
      queue[i] = {
        ...item,
        status: 'merged',
        conflictFiles: [],
        summary: `Merged ${item.branch} into ${item.baseBranch}${item.runTests ? ' (tests green)' : ''}.`,
        updatedAt: new Date().toISOString(),
      };
    } catch (err) {
      try {
        execFileSync('git', ['merge', '--abort'], { cwd: root, stdio: 'pipe' });
      } catch {
        // ignore if not in merge state
      }
      if (preMergeSha) {
        try {
          execFileSync('git', ['reset', '--hard', preMergeSha], { cwd: root, stdio: 'pipe' });
        } catch {
          // ignore
        }
      }
      conflictCount += 1;
      queue[i] = {
        ...item,
        status: 'conflict',
        summary: err instanceof Error ? err.message.slice(0, 220) : 'Live merge failed',
        updatedAt: new Date().toISOString(),
      };
    }
  }

  writeJsonArray(dir, abs, queue);
  const message = dryRun
    ? `Merge queue dry-run probed ${processed} branch(es): ${processed - conflictCount} clean, ${conflictCount} conflict(s).`
    : `Merge queue processed ${processed} branch(es): ${mergedCount} merged, ${conflictCount} conflict(s).`;

  return { dryRun, processed, mergedCount, conflictCount, queue, message };
}
