import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createAcpAgentRuntime } from '@mistriwork/acp';
import { DRAFT_STORAGE_KEY, updateDraftMap } from '../pages/workbench/dailyWorkflowHelpers.ts';
import { migrateDrafts, readDrafts, saveDraft } from '../pages/workbench/draftStore.ts';
import { runEnvironmentDoctor, testCodexConnection } from '../server/doctor.ts';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: i => [...values.keys()][i] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => values.clear(),
  };
}

test('upgrade keeps all 41 unsent drafts, including long and recently edited low IDs', () => {
  const storage = memoryStorage();
  const prefix = 'account.draft.';
  let legacy = {};
  for (let id = 40; id > 0; id--) legacy = updateDraftMap(legacy, id, 'task ' + id);
  storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(legacy));
  migrateDrafts(storage, prefix);
  const text = 'x'.repeat(13000);
  saveDraft(storage, prefix, 1, text, readDrafts(storage, prefix)[1]);
  saveDraft(storage, prefix, 41, 'task 41', []);
  const drafts = readDrafts(storage, prefix);
  assert.equal(storage.getItem(DRAFT_STORAGE_KEY), null);
  assert.equal(Object.keys(drafts).length, 41);
  for (let id = 1; id <= 41; id++) assert.equal(drafts[id][0].text, id === 1 ? text : 'task ' + id);
  assert.deepEqual(readDrafts(storage, 'other.draft.'), {});
});

test('two edits, including a concurrent clear, survive reload and only known copies are retired', () => {
  const storage = memoryStorage();
  const prefix = 'draft.';
  const base = saveDraft(storage, prefix, 4, 'A', []);
  saveDraft(storage, prefix, 4, 'B', [base]);
  saveDraft(storage, prefix, 4, 'A+C', [base]);
  const versions = readDrafts(storage, prefix)[4];
  assert.deepEqual(versions.map(v => v.text).sort(), ['A+C', 'B']);
  saveDraft(storage, prefix, 4, '', versions);
  saveDraft(storage, prefix, 4, 'B + A+C', versions);
  assert.deepEqual(readDrafts(storage, prefix)[4].map(v => v.text).sort(), ['', 'B + A+C']);
  storage.setItem = () => { throw Error('Quota exceeded'); };
  assert.throws(() => saveDraft(storage, prefix, 4, 'new', readDrafts(storage, prefix)[4]));
  assert.equal(readDrafts(storage, prefix)[4].length, 2);
});

test('Codex verification requires a successful prompt and cleans up the isolated folder', async () => {
  for (const outcome of ['verified', 'sign-in', 'failed']) {
    let folder = '';
    const result = await testCodexConnection((kind, cwd, options) => {
      assert.equal(kind, 'acp_codex');
      assert.equal(options?.injectSelfMcp, false);
      assert.deepEqual(readdirSync(cwd), []);
      folder = cwd;
      return createAcpAgentRuntime({
        id: 'controlled', command: process.execPath,
        args: [resolve('tests/fixtures/task-agent.mjs'), outcome], cwd, defaultCwd: cwd,
      });
    });
    assert.equal(result, outcome);
    assert.ok(folder && !existsSync(folder));
  }
});

test('passive doctor checks cannot verify Codex, even with a key present', async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousHome = process.env.CODEX_HOME;
  try {
    delete process.env.OPENAI_API_KEY;
    process.env.CODEX_HOME = resolve('tests/fixtures');
    const missing = await runEnvironmentDoctor();
    assert.equal(missing.items.find(item => item.id === 'acp_codex')?.connection, 'sign-in');
    process.env.OPENAI_API_KEY = 'synthetic-key-for-presence-check';
    const report = await runEnvironmentDoctor();
    const check = report.items.find(item => item.id === 'acp_codex');
    assert.equal(check?.connection, 'unverified');
    assert.equal(check?.status, 'warning');
    assert.ok(!JSON.stringify(report).includes(process.env.OPENAI_API_KEY));
  } finally {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previousHome;
  }
});
