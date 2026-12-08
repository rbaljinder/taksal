/**
 * Live SSE Streaming Route for Worktree Terminal Output & Managed Service Logs (`routes/terminal-stream.route.ts`).
 *
 * Mounted by Mistri 1.7.0 at:
 *   - `GET /taksal/terminal-stream?workspaceId=<id>`  -> streams live worktree terminal chunks (`start`, `chunk`, `done`)
 *   - `GET /taksal/terminal-stream?processId=<id>`    -> streams live managed dev-service stdout/stderr chunks (`chunk`, `exit`)
 */
import { defineRoute } from '@mistriwork/mistri/commands';
import { subscribeProcessLogsByPid, type ProcessLogEvent } from '../server/processes.ts';
import { subscribeWorkspaceTerminal, type TerminalStreamEvent } from '../server/terminalRunner.ts';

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
  auth: 'signedIn',
  reads: ['session_process'],
  timeout: 30_000,
  async handle(ctx) {
    const rawWorkspaceId = ctx.query.get('workspaceId');
    const rawProcessId = ctx.query.get('processId');

    if (rawWorkspaceId) {
      const workspaceId = Number(rawWorkspaceId);
      if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
        return ctx.json({ error: 'Invalid workspaceId' }, 400);
      }

      const stream = createEventQueue(ctx.signal);
      const unsubscribe = subscribeWorkspaceTerminal(workspaceId, (ev: TerminalStreamEvent) => {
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
    }

    if (rawProcessId) {
      const processId = Number(rawProcessId);
      if (!Number.isInteger(processId) || processId <= 0) {
        return ctx.json({ error: 'Invalid processId' }, 400);
      }
      const proc = await ctx.db.session_process.get(processId);
      if (!proc) {
        return ctx.notFound('Session process not found');
      }

      const stream = createEventQueue(ctx.signal);
      const pid = typeof proc.pid === 'number' ? proc.pid : null;
      let unsubscribe = () => {};

      if (pid) {
        unsubscribe = subscribeProcessLogsByPid(pid, (ev: ProcessLogEvent) => {
          stream.push({ event: ev.type, data: ev });
        });
      } else if (proc.log_tail) {
        stream.push({ event: 'chunk', data: { type: 'chunk', pid: 0, data: String(proc.log_tail) } });
      }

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
    }

    return ctx.json({ error: 'Specify either workspaceId or processId query parameter.' }, 400);
  },
});
