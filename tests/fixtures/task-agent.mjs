// Minimal stdio ACP peer for exercising the real client, stream bridge and cancellation.
import { createInterface } from 'node:readline';
import { basename } from 'node:path';
import { existsSync } from 'node:fs';

const sessionId = basename(process.cwd());
const send = body => console.log(JSON.stringify({ jsonrpc: '2.0', ...body }));
let pending;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  if (method === 'initialize') send({ id, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } });
  else if (method === 'session/new' && sessionId === 'locked') send({ id, error: { code: -32000, message: 'Authentication required' } });
  else if (method === 'session/new') send({ id, result: { sessionId } });
  else if (method === 'session/prompt') {
    if (process.argv[2] === 'sign-in') {
      send({ id, error: { code: -32000, message: 'Authentication required' } });
      continue;
    }
    if (process.argv[2]) {
      send({ method: 'session/update', params: { sessionId, update: {
        sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: process.argv[2] === 'verified' ? 'TAKSAL_OK' : 'unexpected' },
      } } });
      send({ id, result: { stopReason: 'end_turn' } });
      continue;
    }
    pending = id;
    send({ method: 'session/update', params: { sessionId, update: {
      sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Reading ' + sessionId },
    } } });
    const timer = setInterval(() => {
      if (pending == null || existsSync('finish')) {
        clearInterval(timer);
        if (pending != null) send({ id, result: { stopReason: 'end_turn' } });
      }
    }, 20);
  } else if (method === 'session/cancel') {
    send({ id: pending, result: { stopReason: 'cancelled' } });
    pending = null;
  } else if (id != null) send({ id, result: {} });
}
