/**
 * Multiplayer Collaborative Thread Steering (`server/multiplayerSteering.ts`).
 *
 * Wave 65.2:
 * - Upgrades live presence soft-lock into active multi-tab / multi-engineer steering:
 *   co-reviewers can queue typed steering notes (`steer`, `constraint`, `approval_note`)
 *   against any active session in `.taksal/steering.json`.
 * - Pending notes are automatically redacted for secrets, surfaced in `ComposerDock.tsx`,
 *   and injected + marked delivered on the next agent turn (`beforeTurn`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function redactSecrets(text: string): string {
  return text
    .replace(/\b(sk-ant-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[A-Za-z0-9_-]{20,})\b/g, '[REDACTED_SECRET]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{16,}/gi, '$1[REDACTED_SECRET]');
}

export type SteeringNoteKind = 'steer' | 'constraint' | 'approval_note';

export interface CollaborativeSteeringNote {
  readonly id: string;
  readonly sessionId: number;
  readonly author: string;
  readonly kind: SteeringNoteKind;
  readonly body: string;
  readonly createdAt: string;
  readonly consumedAt?: string;
}

function steeringPath(repoRoot: string): { readonly dir: string; readonly abs: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, 'steering.json');
  if (!abs.startsWith(`${root}/`)) throw new Error('Steering store escapes repository root.');
  return { dir, abs };
}

function readAllNotes(repoRoot: string): readonly CollaborativeSteeringNote[] {
  const { abs } = steeringPath(repoRoot);
  if (!existsSync(abs)) return [];
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as { notes?: CollaborativeSteeringNote[] };
    return Array.isArray(parsed.notes) ? parsed.notes.slice(0, 120) : [];
  } catch {
    return [];
  }
}

function writeAllNotes(repoRoot: string, notes: readonly CollaborativeSteeringNote[]): void {
  const { dir, abs } = steeringPath(repoRoot);
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, JSON.stringify({ version: 1, notes: notes.slice(0, 120) }, null, 2), 'utf8');
}

export function listSessionSteeringNotes(
  repoRoot: string,
  sessionId?: number,
  options?: { readonly pendingOnly?: boolean },
): readonly CollaborativeSteeringNote[] {
  return readAllNotes(repoRoot).filter((n) => {
    if (sessionId && sessionId > 0 && n.sessionId !== sessionId) return false;
    if (options?.pendingOnly && n.consumedAt) return false;
    return true;
  });
}

export function postCollaborativeSteeringNote(
  repoRoot: string,
  input: {
    readonly sessionId: number;
    readonly author?: string;
    readonly kind?: SteeringNoteKind;
    readonly body: string;
  },
): { readonly created: CollaborativeSteeringNote; readonly notes: readonly CollaborativeSteeringNote[] } {
  const body = redactSecrets(input.body.trim()).slice(0, 800);
  if (!body) throw new Error('Steering note body cannot be empty.');
  const kind: SteeringNoteKind =
    input.kind === 'constraint' || input.kind === 'approval_note' ? input.kind : 'steer';
  const created: CollaborativeSteeringNote = {
    id: `steer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    sessionId: Math.max(1, Math.floor(input.sessionId)),
    author: (input.author?.trim() || 'co-reviewer').slice(0, 48),
    kind,
    body,
    createdAt: new Date().toISOString(),
  };
  const next = [created, ...readAllNotes(repoRoot)].slice(0, 120);
  writeAllNotes(repoRoot, next);
  return { created, notes: next.filter((n) => n.sessionId === created.sessionId) };
}

export function acknowledgeSteeringNote(
  repoRoot: string,
  noteId: string,
): { readonly acknowledged: boolean; readonly notes: readonly CollaborativeSteeringNote[] } {
  const all = readAllNotes(repoRoot);
  let acknowledged = false;
  const now = new Date().toISOString();
  const next = all.map((n) => {
    if (n.id !== noteId) return n;
    acknowledged = true;
    return { ...n, consumedAt: n.consumedAt ?? now };
  });
  if (acknowledged) writeAllNotes(repoRoot, next);
  return { acknowledged, notes: next };
}

/** Consume all pending steering notes for a session and return a formatted `beforeTurn` injection block. */
export function consumePendingSteeringBlock(repoRoot: string, sessionId: number): string | null {
  if (!sessionId || sessionId <= 0) return null;
  const all = readAllNotes(repoRoot);
  const pending = all.filter((n) => n.sessionId === sessionId && !n.consumedAt);
  if (pending.length === 0) return null;
  const now = new Date().toISOString();
  const pendingIds = new Set(pending.map((p) => p.id));
  const next = all.map((n) => (pendingIds.has(n.id) ? { ...n, consumedAt: now } : n));
  writeAllNotes(repoRoot, next);

  const lines = ['[MULTIPLAYER CO-REVIEWER STEERING NOTES — APPLY IN THIS TURN]'];
  for (const p of pending.slice(0, 8)) {
    lines.push(`- [${p.kind}] @${p.author}: ${p.body}`);
  }
  return lines.join('\n');
}
