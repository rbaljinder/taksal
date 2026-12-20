/**
 * Durable SQLite ACP Session Store & Historical Turn-Index Forking (`server/acpSessionStore.ts`).
 *
 * Wave 111 (Mistri 1.20.3 `@mistriwork/acp`):
 * - Persists external ACP coding sessions (Claude Code, Codex, Gemini, Custom ACP) in a local
 *   SQLite database via `@mistriwork/acp`'s `createSqliteAcpSessionStore` (`node:sqlite`).
 * - Records every completed ACP turn (prompt, assistant reply, stop reason, tool calls, token usage)
 *   so sessions survive server restarts and pooled ACP idle evictions.
 * - Supports atomic historical turn-index forking (`forkSession(sourceId, { upToTurnIndex })`)
 *   and deterministic turn replay (`replaySession`).
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  createMemoryAcpSessionStore,
  createSqliteAcpSessionStore,
  type AcpSessionReplayBundle,
  type AcpSessionStore,
  type AcpStopReason,
  type AcpToolCallRecord,
  type ForkAcpSessionOptions,
  type ListAcpSessionsOptions,
  type PersistedAcpSession,
  type PersistedAcpSessionStatus,
  type PersistedAcpTurn,
} from '@mistriwork/acp';

export type {
  AcpSessionReplayBundle,
  AcpSessionStore,
  ForkAcpSessionOptions,
  ListAcpSessionsOptions,
  PersistedAcpSession,
  PersistedAcpTurn,
};

let sharedStore: AcpSessionStore | null = null;
let sharedStorePath: string | null = null;

export function resolveDefaultAcpSessionDbPath(): string {
  const override = process.env.TAKSAL_ACP_SESSION_DB?.trim();
  if (override) return override;
  const dataDir = process.env.TAKSAL_DATA_DIR?.trim() || resolve(process.cwd(), '.taksal');
  return resolve(dataDir, 'acp-sessions.db');
}

/** Open a durable SQLite-backed (or in-memory when `dbPath === ':memory:'`) ACP session store. */
export function openTaksalAcpSessionStore(dbPath?: string): AcpSessionStore {
  const target = dbPath?.trim() || resolveDefaultAcpSessionDbPath();
  if (target === ':memory:') {
    return createMemoryAcpSessionStore();
  }
  mkdirSync(dirname(target), { recursive: true });
  return createSqliteAcpSessionStore(target);
}

/** Lazy singleton durable SQLite ACP session store shared by Taksal's server runtime. */
export function getSharedAcpSessionStore(): AcpSessionStore {
  const target = resolveDefaultAcpSessionDbPath();
  if (!sharedStore || sharedStorePath !== target) {
    if (sharedStore?.close) {
      try {
        void sharedStore.close();
      } catch {
        // ignore previous close errors
      }
    }
    sharedStore = openTaksalAcpSessionStore(target);
    sharedStorePath = target;
  }
  return sharedStore;
}

/** Close and clear the shared ACP session store (used during graceful shutdown and unit tests). */
export async function resetSharedAcpSessionStore(): Promise<void> {
  if (sharedStore?.close) {
    await Promise.resolve(sharedStore.close()).catch(() => undefined);
  }
  sharedStore = null;
  sharedStorePath = null;
}

/** Canonical store key for a Taksal numeric or string session ID. */
export function acpStoreKeyForSession(sessionId: string | number): string {
  const raw = String(sessionId).trim();
  return raw.startsWith('taksal-acp-') ? raw : `taksal-acp-${raw}`;
}

export interface RecordAcpTurnInput {
  readonly store?: AcpSessionStore;
  readonly sessionId: string | number;
  readonly title: string;
  readonly agentId: string;
  readonly model?: string;
  readonly cwd?: string;
  readonly branch?: string;
  readonly prompt: string;
  readonly assistantText: string;
  readonly stopReason?: AcpStopReason;
  readonly toolCalls?: readonly AcpToolCallRecord[];
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costUsd?: number;
  readonly status?: PersistedAcpSessionStatus;
}

/** Upsert session metadata and durably append one completed ACP turn to SQLite. */
export async function recordAcpTurnToStore(input: RecordAcpTurnInput): Promise<{
  readonly session: PersistedAcpSession;
  readonly turn: PersistedAcpTurn;
}> {
  const store = input.store ?? getSharedAcpSessionStore();
  const id = acpStoreKeyForSession(input.sessionId);
  const existing = await store.getSession(id);
  const session =
    existing ??
    (await store.saveSession({
      id,
      title: input.title || `Session #${input.sessionId}`,
      agentId: input.agentId,
      model: input.model,
      cwd: input.cwd,
      branch: input.branch,
      status: 'active',
    }));

  const turn = await store.appendTurn(id, {
    prompt: input.prompt,
    assistantText: input.assistantText,
    stopReason: input.stopReason,
    toolCalls: input.toolCalls ?? [],
    usage:
      input.inputTokens != null || input.outputTokens != null || input.costUsd != null
        ? {
            tokensIn: input.inputTokens ?? 0,
            tokensOut: input.outputTokens ?? 0,
            ...(input.costUsd != null ? { costUsd: input.costUsd } : {}),
          }
        : undefined,
    completedAt: new Date().toISOString(),
  });

  const updated =
    (await store.updateSessionStatus(id, input.status ?? 'active')) ?? session;

  return { session: updated, turn };
}

/** Replay persisted ACP turns from SQLite into a bounded multi-turn history list. */
export async function replayAcpSessionHistory(
  sessionId: string | number,
  options?: { readonly store?: AcpSessionStore; readonly upToTurnIndex?: number },
): Promise<{
  readonly bundle: AcpSessionReplayBundle | null;
  readonly history: readonly { readonly role: 'user' | 'assistant'; readonly content: string }[];
}> {
  const store = options?.store ?? getSharedAcpSessionStore();
  const bundle = await store.replaySession(acpStoreKeyForSession(sessionId), options?.upToTurnIndex);
  if (!bundle) {
    return { bundle: null, history: [] };
  }
  const history: { readonly role: 'user' | 'assistant'; readonly content: string }[] = [];
  for (const turn of bundle.turns) {
    if (turn.prompt.trim()) history.push({ role: 'user', content: turn.prompt });
    if (turn.assistantText.trim()) history.push({ role: 'assistant', content: turn.assistantText });
  }
  return { bundle, history };
}

/** Atomically fork a persisted ACP session at an optional inclusive 0-based `upToTurnIndex`. */
export async function forkAcpSessionAtTurn(
  sourceSessionId: string | number,
  options?: ForkAcpSessionOptions & {
    readonly targetSessionId?: string | number;
    readonly store?: AcpSessionStore;
  },
): Promise<AcpSessionReplayBundle | null> {
  const store = options?.store ?? getSharedAcpSessionStore();
  const sourceKey = acpStoreKeyForSession(sourceSessionId);
  const existing = await store.getSession(sourceKey);
  if (!existing) return null;

  const newSessionId =
    options?.newSessionId ??
    (options?.targetSessionId != null ? acpStoreKeyForSession(options.targetSessionId) : undefined);

  return store.forkSession(sourceKey, {
    ...(newSessionId ? { newSessionId } : {}),
    ...(options?.title ? { title: options.title } : {}),
    ...(options?.branch ? { branch: options.branch } : {}),
    ...(options?.upToTurnIndex != null ? { upToTurnIndex: options.upToTurnIndex } : {}),
  });
}

/** List persisted ACP sessions from the durable SQLite store. */
export async function listDurableAcpSessions(
  options?: ListAcpSessionsOptions & { readonly store?: AcpSessionStore },
): Promise<readonly PersistedAcpSession[]> {
  const store = options?.store ?? getSharedAcpSessionStore();
  return store.listSessions({
    tenantId: options?.tenantId,
    actorId: options?.actorId,
    status: options?.status,
    limit: options?.limit ?? 50,
  });
}
