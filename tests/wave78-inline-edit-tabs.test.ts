import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLineRangeReplacement,
  buildInlineEditUnifiedDiff,
  closeOpenEditorTab,
  stepDiagnosticCursor,
  upsertOpenEditorTab,
  type OpenEditorTab,
} from '../pages/workbench/editorTabsHelpers.ts';

test('Wave 78.1: Multi-tab editor strip upserts, preserves dirty tabs on eviction, and falls back cleanly on close', () => {
  let tabs: readonly OpenEditorTab[] = [];
  for (let i = 1; i <= 9; i += 1) {
    tabs = upsertOpenEditorTab(tabs, {
      workspaceId: 1,
      path: `src/file${i}.ts`,
      dirty: i === 1,
    });
  }
  assert.equal(tabs.length, 8, 'Should cap open tabs at 8');
  assert.ok(tabs.some((t) => t.path === 'src/file1.ts'), 'Should preserve dirty tab when evicting oldest clean tab');
  assert.equal(tabs.some((t) => t.path === 'src/file2.ts'), false, 'Should evict oldest clean tab first');

  const closed = closeOpenEditorTab(tabs, 1, 'src/file9.ts');
  assert.equal(closed.nextTabs.length, 7);
  assert.equal(closed.nextActive?.path, 'src/file8.ts');
});

test('Wave 78.2: Inline Edit line replacement, unified diff builder, and LSP diagnostic cursor stepping', () => {
  const src = ['const a = 1;', 'const b = 2;', 'const c = a + b;', 'export { c };'].join('\n');
  const applied = applyLineRangeReplacement(src, 2, 3, 'const b = 20;\nconst c = a * b;');
  assert.equal(applied.nextContent, ['const a = 1;', 'const b = 20;', 'const c = a * b;', 'export { c };'].join('\n'));

  const diff = buildInlineEditUnifiedDiff({
    path: 'src/math.ts',
    startLine: 2,
    removedLines: applied.removedLines,
    addedLines: applied.addedLines,
  });
  assert.ok(diff.includes('@@ -2,2 +2,2 @@'));
  assert.ok(diff.includes('-const b = 2;'));
  assert.ok(diff.includes('+const b = 20;'));

  assert.equal(stepDiagnosticCursor(3, -1, 'next'), 0);
  assert.equal(stepDiagnosticCursor(3, 0, 'prev'), 2);
  assert.equal(stepDiagnosticCursor(3, 2, 'next'), 0);
  assert.equal(stepDiagnosticCursor(0, 0, 'next'), -1);
});
