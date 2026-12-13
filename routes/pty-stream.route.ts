/**
 * Live Interactive PTY SSE Stream Route (`routes/pty-stream.route.ts`).
 *
 * Wave 58: Mounted by Mistri at `GET /taksal/pty-stream?workspaceId=<id>&tabId=<tab>&cols=<c>&rows=<r>`.
 * Creates or attaches a persistent `node-pty` session locked to the workspace's Git worktree,
 * replays existing scrollback, and streams raw ANSI/VT100 chunks (`ready`, `data`, `exit`).
 */
import { existsSync } from 'node:fs';
import { defineRoute } from '@mistriwork/mistri/commands';
import {
  createOrAttachPtySession,
  isPtyAvailable,
  sanitizePtyTabId,
  subscribePtySession,
  type PtyStreamEvent,
} from '../server/ptyManager.ts';

interface SseMessage {
  readonly event: string;
  readonly data: unknown;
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
          await new Promise<void>((resolve) => {
            notify = resolve;
          });
        }
      },
    },
  };
}

export default defineRoute({
  methods: ['GET'],
  auth: { roles: ['operator', 'owner', 'admin'] },
  reads: ['workspace', 'repository'],
  timeout: 30_000,
  async handle(ctx) {
    if (ctx.query.get('capability') === '1') return ctx.json({ available: isPtyAvailable() });
    if (!isPtyAvailable()) {
      return ctx.json({ ok: false, error: 'Interactive PTY (node-pty) is not available on this host.' }, 503);
    }

    const rawWorkspaceId = ctx.query.get('workspaceId');
    const workspaceId = Number(rawWorkspaceId);
    if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
      return ctx.json({ error: 'Invalid workspaceId' }, 400);
    }

    const ws = await ctx.db.workspace.get(workspaceId);
    if (!ws) {
      return ctx.notFound('Workspace not found');
    }

    let resolvedCwd = typeof ws.worktree_path === 'string' && existsSync(ws.worktree_path) ? ws.worktree_path : '';
    if (!resolvedCwd && typeof ws.repository_id === 'number') {
      const repo = await ctx.db.repository.get(ws.repository_id);
      if (repo && typeof repo.local_path === 'string' && existsSync(repo.local_path)) {
        resolvedCwd = repo.local_path;
      }
    }
    if (!resolvedCwd) {
      resolvedCwd = process.cwd();
    }

    const tabId = sanitizePtyTabId(ctx.query.get('tabId'));
    const label = ctx.query.get('label') ?? tabId;
    const cols = Number(ctx.query.get('cols') ?? '100');
    const rows = Number(ctx.query.get('rows') ?? '24');

    const opened = createOrAttachPtySession({
      workspaceId,
      tabId,
      label,
      cwd: resolvedCwd,
      cols: Number.isFinite(cols) ? cols : 100,
      rows: Number.isFinite(rows) ? rows : 24,
    });
    if (!opened.ok) {
      return ctx.json({ ok: false, error: opened.error }, 400);
    }

    const stream = createEventQueue(ctx.signal);
    const unsubscribe = subscribePtySession(workspaceId, tabId, (ev: PtyStreamEvent) => {
      stream.push({ event: ev.type, data: ev });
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
