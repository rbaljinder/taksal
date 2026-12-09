/**
 * Live SSE Streaming Route for Multi-Agent Task DAG Execution (`routes/workflow-stream.route.ts`).
 *
 * Mounted by Mistri 1.7.0 at:
 *   - `GET /taksal/workflow-stream?sessionId=<id>`
 *     Streams live `dag_start`, `wave_start`, `node_start`, `node_done`, and `dag_done` events.
 */
import { defineRoute } from '@mistriwork/mistri/commands';
import { subscribeSessionWorkflow, type WorkflowStreamEvent } from '../server/workflowStream.ts';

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
  timeout: 30_000,
  async handle(ctx) {
    const rawSessionId = ctx.query.get('sessionId');
    const sessionId = Number(rawSessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return ctx.json({ error: 'Invalid sessionId' }, 400);
    }

    const stream = createEventQueue(ctx.signal);
    const unsubscribe = subscribeSessionWorkflow(sessionId, (ev: WorkflowStreamEvent) => {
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
