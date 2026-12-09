/**
 * Live Multi-Agent Task DAG SSE Event Bus (`server/workflowStream.ts`).
 *
 * Wave 34:
 * - Publishes real-time topological wave & node progress (`dag_start`, `wave_start`,
 *   `node_start`, `node_done`, `dag_done`) for active sessions so Mission Control
 *   streams node state transitions over SSE while `runWorkflowDag` executes.
 */

export type WorkflowStreamEventType = 'dag_start' | 'wave_start' | 'node_start' | 'node_done' | 'dag_done';

export interface WorkflowStreamEvent {
  readonly type: WorkflowStreamEventType;
  readonly sessionId: number;
  readonly label: string;
  readonly wavesCount?: number;
  readonly waveIndex?: number;
  readonly node?: {
    readonly id: string;
    readonly title: string;
    readonly role: string;
    readonly waveIndex: number;
    readonly status: 'queued' | 'running' | 'completed' | 'failed' | 'skipped';
    readonly summary?: string;
    readonly tokensUsed?: number;
    readonly durationMs?: number;
  };
  readonly ok?: boolean;
  readonly summary?: string;
  readonly ts: number;
}

type WorkflowListener = (ev: WorkflowStreamEvent) => void;

const listenersBySession = new Map<number, Set<WorkflowListener>>();

export function subscribeSessionWorkflow(sessionId: number, listener: WorkflowListener): () => void {
  let set = listenersBySession.get(sessionId);
  if (!set) {
    set = new Set();
    listenersBySession.set(sessionId, set);
  }
  set.add(listener);
  return () => {
    const cur = listenersBySession.get(sessionId);
    if (!cur) return;
    cur.delete(listener);
    if (cur.size === 0) listenersBySession.delete(sessionId);
  };
}

export function emitWorkflowEvent(sessionId: number, event: WorkflowStreamEvent): void {
  const set = listenersBySession.get(sessionId);
  if (!set || set.size === 0) return;
  for (const listener of set) {
    try {
      listener(event);
    } catch {
      // keep stream resilient if a subscriber throws
    }
  }
}
