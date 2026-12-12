/**
 * Waves 58–59 Verification Suite (`tests/wave58-59-pty-hooks-onboarding.test.ts`):
 * - Wave 58: Persistent interactive PTY manager (`node-pty`, real TTY, write input, resize, scrollback replay, close)
 * - Wave 59.1: Programmable `.taksal/hooks.json` lifecycle hooks (`PreToolUse` deterministic block, `PostToolUse` context injection, `SessionStart`, CLI parity)
 * - Wave 59.2: Zero-friction external rules (`.cursor/rules/*.mdc`, `CLAUDE.md`) & local CLI session (`~/.claude`, `~/.codex`) discovery + secret-redacted import
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  HOOK_PRESETS,
  loadRepoHooksConfig,
  runRepoLifecycleHooks,
  saveRepoHooksConfig,
} from '../server/hooks.ts';
import { listKnowledgeDocs } from '../server/knowledgeBase.ts';
import { loadRepoMemory } from '../server/memory.ts';
import {
  discoverExternalRepoRules,
  discoverLocalCliSessions,
  importExternalRepoRules,
  readLocalCliSessionTranscript,
} from '../server/onboardingImport.ts';
import {
  closeAllWorkspacePtySessions,
  createOrAttachPtySession,
  isPtyAvailable,
  listPtyTabs,
  resizePtySession,
  subscribePtySession,
  writePtyInput,
} from '../server/ptyManager.ts';

test('Wave 58: persistent interactive PTY spawns real TTY, streams ANSI output, resizes, and replays scrollback', async () => {
  assert.equal(isPtyAvailable(), true, 'Expected node-pty to be available on host');
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w58-pty-'));
  const wsId = 9858;
  try {
    const opened = createOrAttachPtySession({
      workspaceId: wsId,
      tabId: 'shell-1',
      label: 'Shell 1',
      cwd: dir,
      cols: 90,
      rows: 24,
    });
    assert.equal(opened.ok, true);
    if (!opened.ok) return;
    assert.equal(opened.reused, false);
    assert.equal(listPtyTabs(wsId).length, 1);

    let captured = '';
    const unsub = subscribePtySession(wsId, 'shell-1', (ev) => {
      if (ev.type === 'data' && ev.data) captured += ev.data;
    });

    const resized = resizePtySession(wsId, 'shell-1', 110, 30);
    assert.equal(resized.ok, true);
    assert.equal(resized.cols, 110);

    const written = writePtyInput(wsId, 'shell-1', 'echo TAKSAL_PTY_ALIVE && tty\r');
    assert.equal(written.ok, true);

    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && !captured.includes('TAKSAL_PTY_ALIVE')) {
      await new Promise((r) => setTimeout(r, 40));
    }
    unsub();
    assert.match(captured, /TAKSAL_PTY_ALIVE/);

    // Verify re-attach reuses the live PTY and replays buffered scrollback immediately.
    const reattached = createOrAttachPtySession({
      workspaceId: wsId,
      tabId: 'shell-1',
      cwd: dir,
    });
    assert.equal(reattached.ok, true);
    if (reattached.ok) assert.equal(reattached.reused, true);

    let replayed = '';
    const unsub2 = subscribePtySession(wsId, 'shell-1', (ev) => {
      if (ev.type === 'data' && ev.data) replayed += ev.data;
    });
    unsub2();
    assert.match(replayed, /TAKSAL_PTY_ALIVE/);
  } finally {
    closeAllWorkspacePtySessions(wsId);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 59.1: programmable .taksal/hooks.json blocks protected PreToolUse edits, injects PostToolUse context, and supports exit-2 blocks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w59-hooks-'));
  try {
    const lockPreset = HOOK_PRESETS.find((p) => p.id === 'block-lockfile-edits')!;
    const tsPreset = HOOK_PRESETS.find((p) => p.id === 'post-edit-typecheck-hint')!;
    saveRepoHooksConfig(dir, [
      lockPreset.entry,
      tsPreset.entry,
      {
        id: 'exit2-stop-gate',
        event: 'Stop',
        matcher: '*',
        command: 'echo "Missing release notes" >&2; exit 2',
        enabled: true,
      },
    ]);

    const loaded = loadRepoHooksConfig(dir);
    assert.equal(loaded.existsOnDisk, true);
    assert.equal(loaded.config.hooks.length, 3);

    // PreToolUse blocks package-lock.json edit deterministically
    const blocked = await runRepoLifecycleHooks(dir, {
      event: 'PreToolUse',
      worktreePath: dir,
      toolName: 'write_file',
      toolInput: { path: 'package-lock.json' },
    });
    assert.equal(blocked.decision, 'block');
    assert.equal(blocked.blockedBy, 'protect-lockfiles');
    assert.match(blocked.reason ?? '', /Protected file/i);

    // PreToolUse allows normal source file edits
    const allowed = await runRepoLifecycleHooks(dir, {
      event: 'PreToolUse',
      worktreePath: dir,
      toolName: 'write_file',
      toolInput: { path: 'src/app.ts' },
    });
    assert.equal(allowed.decision, 'allow');

    // PostToolUse injects additionalContext after TypeScript file edits
    const post = await runRepoLifecycleHooks(dir, {
      event: 'PostToolUse',
      worktreePath: dir,
      toolName: 'edit_file',
      toolInput: { path: 'src/app.ts' },
    });
    assert.equal(post.decision, 'allow');
    assert.equal(post.additionalContext.length, 1);
    assert.match(post.additionalContext[0] ?? '', /Modified TypeScript file/i);

    // Exit code 2 deterministically blocks Stop gate
    const stopGate = await runRepoLifecycleHooks(dir, {
      event: 'Stop',
      worktreePath: dir,
    });
    assert.equal(stopGate.decision, 'block');
    assert.match(stopGate.reason ?? '', /Missing release notes/);

    // CLI parity: taksal hooks test --json
    const cliBin = resolve(process.cwd(), 'bin', 'taksal.mjs');
    const cliOut = JSON.parse(
      execFileSync(process.execPath, [cliBin, 'hooks', 'test', '--event', 'PreToolUse', '--tool', 'write_file', '--path', 'package-lock.json', '--json'], {
        cwd: dir,
        encoding: 'utf8',
      }),
    ) as { decision: string };
    assert.equal(cliOut.decision, 'block');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Wave 59.2: discovers & imports .cursor/rules, CLAUDE.md, and secret-redacted local ~/.claude & ~/.codex CLI sessions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taksal-w59-import-'));
  const fakeHome = mkdtempSync(join(tmpdir(), 'taksal-w59-home-'));
  try {
    mkdirSync(join(dir, '.cursor', 'rules'), { recursive: true });
    writeFileSync(join(dir, '.cursor', 'rules', 'style.mdc'), 'Always use strict TypeScript and zero any casts.\n', 'utf8');
    writeFileSync(join(dir, 'CLAUDE.md'), '# Repo Guide\nRun npm run check:all before pushing.\n', 'utf8');

    const rules = discoverExternalRepoRules(dir);
    assert.equal(rules.length, 2);
    assert.ok(rules.some((r) => r.relativePath === '.cursor/rules/style.mdc'));
    assert.ok(rules.some((r) => r.relativePath === 'CLAUDE.md'));

    const imported = importExternalRepoRules(dir, { target: 'both' });
    assert.equal(imported.importedCount, 2);
    assert.ok(listKnowledgeDocs(dir).length >= 2);
    assert.ok(loadRepoMemory(dir).length >= 2);

    // Fake ~/.claude/projects session with an embedded secret to verify redaction
    const claudeDir = join(fakeHome, '.claude', 'projects', 'demo');
    mkdirSync(claudeDir, { recursive: true });
    const sessionFile = join(claudeDir, 'sess-001.jsonl');
    writeFileSync(
      sessionFile,
      [
        JSON.stringify({ type: 'user', message: { role: 'user', content: 'Refactor auth middleware using token sk-ant-secretvalue123456789' } }),
        JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Updated auth middleware safely.' }] } }),
      ].join('\n'),
      'utf8',
    );

    const cliSessions = discoverLocalCliSessions({ homeDir: fakeHome, limit: 5 });
    assert.equal(cliSessions.length, 1);
    assert.equal(cliSessions[0]!.tool, 'claude_code');
    assert.doesNotMatch(cliSessions[0]!.title, /sk-ant-secretvalue/);
    assert.match(cliSessions[0]!.title, /\[REDACTED\]/);

    const transcript = readLocalCliSessionTranscript(sessionFile);
    assert.equal(transcript.messages.length, 2);
    assert.doesNotMatch(transcript.markdownSummary, /sk-ant-secretvalue/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(fakeHome, { recursive: true, force: true });
  }
});
