/**
 * Live SSE Worktree File Watcher Route (`routes/worktree-watch.route.ts`).
 *
 * Wave 114:
 * - Mounted by Mistri at `GET /taksal/worktree-watch?workspaceId=<id>`.
 * - Resolves the trusted worktree path strictly from server-side SQLite (`workspace.worktree_path`)
 *   or registered workspace paths (never accepting raw paths from client query parameters).
 * - Streams debounced `worktree_changed` events so Pierre diffs refresh live when an external
 *   editor or integrated terminal edits files in the worktree.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { defineRoute } from '@mistriwork/mistri/commands';
import {
  getRegisteredWorktreeWatchPath,
  registerWorktreeWatchPath,
  subscribeWorktreeWatch,
  type WorktreeWatchEvent,
} from '../server/worktreeWatcher.ts';

interface SseMessage {
  readonly event: string;
  readonly data: unknown;
}

function resolveWorkspacePathFromDb(workspaceId: number): string | null {
  const cached = getRegisteredWorktreeWatchPath(workspaceId);
  if (cached && existsSync(cached)) return cached;
  const dbCandidates = [
    process.env.TAKSAL_DB_PATH?.trim(),
    resolve(process.cwd(), 'taksal.db'),
  ].filter((p): p is string => Boolean(p));

  for (const dbPath of dbCandidates) {
    if (!existsSync(dbPath)) continue;
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      const row = db
        .prepare('SELECT worktree_path FROM workspace WHERE id = ? LIMIT 1')
        .get(workspaceId) as { worktree_path?: string } | undefined;
      if (row?.worktree_path && existsSync(row.worktree_path)) {
        registerWorktreeWatchPath(workspaceId, row.worktree_path);
        return row.worktree_path;
      }
    } catch {
      // continue to next candidate
    } finally {
      try {
        db?.close();
      } catch {
        // ignore close error
      }
    }
  }
  return null;
}

function createEventQueue(signal: AbortSignal): {
  readonly push: (msg: SseMessage) => void;
  readonly close: () => void;
  readonly iterable: AsyncIterable<SseMessage>;
} {
  const queue: SseMessage[] = [];
  let notify: (() => void) | null = null;
  let closed = false;

  const wake = () => {
    const fn = notify;
    notify = null;
    fn?.();
  };

  const close = () => {
    if (closed) return;
    closed = true;
    wake();
  };

  signal.addEventListener('abort', close, { once: true });

  return {
    push(msg: SseMessage) {
      if (closed) return;
      queue.push(msg);
      wake();
    },
    close,
    iterable: {
      async *[Symbol.asyncIterator]() {
        while (!closed || queue.length > 0) {
          if (queue.length > 0) {
            yield queue.shift()!;
            continue;
          }
          await new Promise<void>((resolveWait) => {
            notify = resolveWait;
          });
        }
      },
    },
  };
}

export default defineRoute({
  methods: ['GET'],
  auth: 'signedIn',
  timeout: 30_000,
  async handle(ctx) {
    const workspaceId = Number(ctx.query.get('workspaceId'));
    if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
      return ctx.json({ error: 'Invalid workspaceId' }, 400);
    }

    const worktreePath = resolveWorkspacePathFromDb(workspaceId);
    const stream = createEventQueue(ctx.signal);

    const unsubscribe = worktreePath
      ? subscribeWorktreeWatch(workspaceId, worktreePath, (ev: WorktreeWatchEvent) => {
          stream.push({ event: 'worktree_changed', data: ev });
        })
      : () => {};

    stream.push({
      event: 'watch_ready',
      data: { workspaceId, watching: Boolean(worktreePath), ts: Date.now() },
    });

    const heartbeat = setInterval(() => {
      stream.push({ event: 'ping', data: { ts: Date.now() } });
    }, 15_000);
    heartbeat.unref?.();

    ctx.signal.addEventListener(
      'abort',
      () => {
        clearInterval(heartbeat);
        unsubscribe();
        stream.close();
      },
      { once: true },
    );

    return ctx.sse(stream.iterable);
  },
});
