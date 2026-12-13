import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createAcpAgentRuntime } from '@mistriwork/acp';
import { AgentRuntimeUnavailable, cancelActiveTurn, closePooledAcpRuntime, executeCodingTurn, hasActiveTurn } from '../server/agent.ts';
import { createLocalCodingModel } from '../server/providers.ts';

test('stream, cancel and refuse sign-in independently in three checkouts', { timeout: 20000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'taksal-acp-'));
  const events: string[] = [];
  const start = (sessionId: string) => executeCodingTurn({
    context: {
      sessionId, runtimeKind: 'acp_codex', worktreePath: join(root, sessionId), workspaceName: sessionId,
      agentRole: 'lead', permissionMode: 'ask', modelId: 'test', branch: 'main', steeringNotes: [],
    },
    prompt: 'Inspect this checkout',
    principal: { accountId: 'local', roles: ['operator'] },
    model: createLocalCodingModel('unused'),
    runtimeFactory: (_, cwd) => createAcpAgentRuntime({
      id: 'controlled', command: process.execPath, args: [resolve('tests/fixtures/task-agent.mjs')], cwd, defaultCwd: cwd,
    }),
    emit(event) {
      const text = JSON.stringify(event);
      if (text.includes('Reading ')) {
        assert.ok(text.includes('Reading ' + sessionId));
        events.push(sessionId);
      }
    },
  });
  try {
    for (const name of ['alpha', 'beta', 'locked']) await mkdir(join(root, name));
    const a = start('alpha');
    const b = start('beta');
    for (let i = 0; i < 200 && new Set(events).size < 2; i++) await wait(25);
    assert.deepEqual(new Set(events), new Set(['alpha', 'beta']));
    assert.ok((await cancelActiveTurn('beta')).cancelled);
    assert.equal((await b).stopReason, 'cancelled');
    assert.ok(hasActiveTurn('alpha'));
    await writeFile(join(root, 'alpha', 'finish'), '');
    const result = await a;
    assert.match(result.text, /Reading alpha/);
    assert.doesNotMatch(result.text, /beta/);
    await assert.rejects(start('locked'), (err: unknown) =>
      err instanceof AgentRuntimeUnavailable && /needs sign-in/.test(err.message));
    assert.equal(hasActiveTurn('locked'), false);
  } finally {
    await closePooledAcpRuntime();
    await rm(root, { recursive: true, force: true });
  }
});
