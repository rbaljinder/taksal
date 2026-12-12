import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractIdentifierAtOffset,
  filterDiagnosticsForFile,
  mergeDiagnosticsIntoAnnotations,
} from '../pages/workbench/editorIntelHelpers.ts';

test('Wave 72.1: extractIdentifierAtOffset extracts identifiers and skips keywords/numbers', () => {
  const line = 'export async function handleRunDiagnostics(workspaceId: number) { return 42; }';
  assert.equal(extractIdentifierAtOffset(line, 26), 'handleRunDiagnostics');
  assert.equal(extractIdentifierAtOffset(line, 46), 'workspaceId');
  // Keywords and numeric literals should return null
  assert.equal(extractIdentifierAtOffset(line, 2), null); // export
  assert.equal(extractIdentifierAtOffset(line, 10), null); // async
  assert.equal(extractIdentifierAtOffset(line, 16), null); // function
  assert.equal(extractIdentifierAtOffset(line, 74), null); // 42
});

test('Wave 72.2: filterDiagnosticsForFile and mergeDiagnosticsIntoAnnotations surface LSP line annotations', () => {
  const diagnostics = [
    { file: './server/worktree.ts', line: 42, col: 7, severity: 'error' as const, code: 'TS2345', message: 'Argument of type string is not assignable' },
    { file: 'server/agent.ts', line: 12, col: 3, severity: 'warning' as const, code: 'no-unused', message: 'Unused variable' },
    { file: 'server/worktree.ts', line: 88, col: 1, severity: 'warning' as const, message: 'Deprecated helper' },
  ];

  const matched = filterDiagnosticsForFile(diagnostics, 'server/worktree.ts');
  assert.equal(matched.length, 2);
  assert.equal(matched[0]!.line, 42);
  assert.equal(matched[1]!.line, 88);

  const merged = mergeDiagnosticsIntoAnnotations(
    [{ id: 'c1', line: 10, body: 'Check edge case' }],
    diagnostics,
    'server/worktree.ts',
  );
  assert.equal(merged.length, 3);
  assert.equal(merged[0]!.body, '[LSP Error · TS2345] Argument of type string is not assignable');
  assert.equal(merged[0]!.line, 42);
  assert.equal(merged[1]!.body, '[LSP Warn] Deprecated helper');
  assert.equal(merged[2]!.id, 'c1');
});
