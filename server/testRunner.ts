/**
 * Auto-Detected Interactive Test Runner & Failure Parser (`server/testRunner.ts`).
 *
 * Wave 49.2: Auto-detects the workspace test runner (`node --test`, `vitest`, `jest`,
 * `pytest`, `go test`, `cargo test`), executes the full suite or a single path-contained
 * test file with zero-secret sanitized child env, and parses structured pass/fail cases
 * with a 1-click "Fix failing test" agent handoff prompt.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSafeChildEnv, killProcessTree } from '@mistriwork/acp';
import { emitWorkspaceTerminalEvent } from './terminalRunner.ts';

const activeTestChildren = new Map<number, ChildProcess>();

export function cancelWorktreeTestRun(workspaceId: number): boolean {
  const child = activeTestChildren.get(workspaceId);
  if (!child) return false;
  activeTestChildren.delete(workspaceId);
  void killProcessTree(child, 800);
  return true;
}

export type DetectedTestFramework = 'node-test' | 'vitest' | 'jest' | 'pytest' | 'go-test' | 'cargo-test' | 'npm-test';

export interface TestCaseResult {
  readonly name: string;
  readonly status: 'passed' | 'failed' | 'skipped';
  readonly durationMs?: number;
  readonly file?: string;
}

export interface WorktreeTestRunReport {
  readonly ok: boolean;
  readonly framework: DetectedTestFramework;
  readonly command: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly skippedCount: number;
  readonly cases: readonly TestCaseResult[];
  readonly failureExcerpt: string;
  readonly summary: string;
}

export function detectWorkspaceTestRunner(worktreePath: string): {
  readonly framework: DetectedTestFramework;
  readonly cmd: string;
  readonly baseArgs: readonly string[];
  readonly label: string;
} {
  const root = resolve(worktreePath);
  const pkgPath = join(root, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
        scripts?: Record<string, string>;
        devDependencies?: Record<string, string>;
        dependencies?: Record<string, string>;
      };
      const testScript = String(pkg.scripts?.test ?? '');
      const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      if (/vitest/i.test(testScript) || allDeps.vitest) {
        return { framework: 'vitest', cmd: 'npx', baseArgs: ['vitest', 'run'], label: 'npx vitest run' };
      }
      if (/jest/i.test(testScript) || allDeps.jest) {
        return { framework: 'jest', cmd: 'npx', baseArgs: ['jest', '--runInBand'], label: 'npx jest' };
      }
      if (/node\s+--test/i.test(testScript)) {
        return { framework: 'node-test', cmd: 'node', baseArgs: ['--test'], label: 'node --test' };
      }
      if (testScript) {
        return { framework: 'npm-test', cmd: 'npm', baseArgs: ['test'], label: 'npm test' };
      }
    } catch {
      // fall through
    }
  }
  if (existsSync(join(root, 'pyproject.toml')) || existsSync(join(root, 'pytest.ini'))) {
    return { framework: 'pytest', cmd: 'pytest', baseArgs: ['-q'], label: 'pytest -q' };
  }
  if (existsSync(join(root, 'go.mod'))) {
    return { framework: 'go-test', cmd: 'go', baseArgs: ['test', './...'], label: 'go test ./...' };
  }
  if (existsSync(join(root, 'Cargo.toml'))) {
    return { framework: 'cargo-test', cmd: 'cargo', baseArgs: ['test'], label: 'cargo test' };
  }
  return { framework: 'node-test', cmd: 'node', baseArgs: ['--test'], label: 'node --test' };
}

/** Parse TAP / Node test / Vitest / Pytest / Go test output lines into structured cases. */
export function parseTestOutputCases(rawOutput: string): TestCaseResult[] {
  const cases: TestCaseResult[] = [];
  const seen = new Set<string>();
  for (const line of rawOutput.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    // Node --test spec reporter: "✔ Test name (12.3ms)" or "✖ Test name (4.1ms)"
    const nodeMatch = /^([✔✖✓✗-])\s+(.+?)(?:\s+\((\d+(?:\.\d+)?)ms\))?$/.exec(t);
    if (nodeMatch) {
      const sym = nodeMatch[1]!;
      const name = nodeMatch[2]!.trim();
      const status: TestCaseResult['status'] =
        sym === '✔' || sym === '✓' ? 'passed' : sym === '-' ? 'skipped' : 'failed';
      const key = `${status}:${name}`;
      if (!seen.has(key)) {
        seen.add(key);
        cases.push({
          name,
          status,
          ...(nodeMatch[3] ? { durationMs: Math.round(Number(nodeMatch[3])) } : {}),
        });
      }
      continue;
    }
    // Go test: "--- PASS: TestFoo (0.01s)" or "--- FAIL: TestBar (0.02s)"
    const goMatch = /^---\s+(PASS|FAIL|SKIP):\s+(\S+)(?:\s+\((\d+(?:\.\d+)?)s\))?/.exec(t);
    if (goMatch) {
      const status: TestCaseResult['status'] =
        goMatch[1] === 'PASS' ? 'passed' : goMatch[1] === 'SKIP' ? 'skipped' : 'failed';
      cases.push({
        name: goMatch[2]!,
        status,
        ...(goMatch[3] ? { durationMs: Math.round(Number(goMatch[3]) * 1000) } : {}),
      });
      continue;
    }
    // Pytest verbose: "tests/test_a.py::test_x PASSED"
    const pyMatch = /^([^\s]+::[^\s]+)\s+(PASSED|FAILED|SKIPPED)/.exec(t);
    if (pyMatch) {
      const status: TestCaseResult['status'] =
        pyMatch[2] === 'PASSED' ? 'passed' : pyMatch[2] === 'SKIPPED' ? 'skipped' : 'failed';
      cases.push({ name: pyMatch[1]!, status, file: pyMatch[1]!.split('::')[0] });
    }
  }
  return cases.slice(0, 120);
}

/** Run detected test suite or single path-contained test file inside worktree. */
export async function runWorktreeTests(
  worktreePath: string,
  options?: { readonly targetFile?: string; readonly timeoutMs?: number; readonly workspaceId?: number },
): Promise<WorktreeTestRunReport> {
  const root = resolve(worktreePath);
  const detected = detectWorkspaceTestRunner(root);
  const args = [...detected.baseArgs];

  if (options?.targetFile?.trim()) {
    const cleanRel = options.targetFile.trim().replace(/^\/+/, '');
    const absTarget = resolve(root, cleanRel);
    if (!absTarget.startsWith(`${root}/`) || !existsSync(absTarget)) {
      throw new Error(`Test file "${cleanRel}" was not found inside the worktree.`);
    }
    if (detected.framework === 'npm-test') {
      args.push('--', cleanRel);
    } else if (detected.framework === 'go-test') {
      args.splice(1, args.length - 1, `./${cleanRel}`);
    } else {
      args.push(cleanRel);
    }
  }

  const command = `${detected.cmd} ${args.join(' ')}`.trim();
  const started = Date.now();
  const wsId = options?.workspaceId;
  const timeoutMs = options?.timeoutMs ?? 60_000;

  if (wsId) {
    cancelWorktreeTestRun(wsId);
    emitWorkspaceTerminalEvent(wsId, { type: 'start', workspaceId: wsId, command });
  }

  const { stdout, stderr, exitCode } = await new Promise<{
    readonly stdout: string;
    readonly stderr: string;
    readonly exitCode: number;
  }>((resolvePromise) => {
    const child = spawn(detected.cmd, args, {
      cwd: root,
      env: buildSafeChildEnv(process.env),
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (wsId) activeTestChildren.set(wsId, child);

    let outBuf = '';
    let errBuf = '';
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (wsId && activeTestChildren.get(wsId) === child) activeTestChildren.delete(wsId);
      if (wsId) {
        emitWorkspaceTerminalEvent(wsId, {
          type: 'done',
          workspaceId: wsId,
          command,
          exitCode: code,
          durationMs: Date.now() - started,
        });
      }
      resolvePromise({ stdout: outBuf, stderr: errBuf, exitCode: code });
    };

    const timer = setTimeout(() => {
      errBuf += `\nTest run timed out after ${Math.round(timeoutMs / 1000)}s.`;
      void killProcessTree(child, 800);
      finish(124);
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on('data', (chunk: Buffer) => {
      const s = chunk.toString('utf8');
      if (outBuf.length < 2 * 1024 * 1024) outBuf += s;
      if (wsId) emitWorkspaceTerminalEvent(wsId, { type: 'chunk', workspaceId: wsId, stream: 'stdout', data: s });
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      const s = chunk.toString('utf8');
      if (errBuf.length < 2 * 1024 * 1024) errBuf += s;
      if (wsId) emitWorkspaceTerminalEvent(wsId, { type: 'chunk', workspaceId: wsId, stream: 'stderr', data: s });
    });
    child.on('error', (err) => {
      errBuf += `\n${err.message}`;
      finish(1);
    });
    child.on('close', (code) => finish(typeof code === 'number' ? code : 1));
  });

  const durationMs = Date.now() - started;
  const combined = `${stdout}\n${stderr}`.trim();
  const cases = parseTestOutputCases(combined);
  const passedCount = cases.filter((c) => c.status === 'passed').length;
  const failedCount = cases.filter((c) => c.status === 'failed').length;
  const skippedCount = cases.filter((c) => c.status === 'skipped').length;
  const ok = exitCode === 0 && failedCount === 0;

  const failureExcerpt = ok ? '' : combined.slice(-3000);
  const summary = ok
    ? `Tests passed (${passedCount || 'all'} passed in ${(durationMs / 1000).toFixed(1)}s · ${detected.framework})`
    : `Tests failed (${failedCount || 1} failed, ${passedCount} passed · exit ${exitCode})`;

  return {
    ok,
    framework: detected.framework,
    command,
    exitCode,
    durationMs,
    passedCount,
    failedCount,
    skippedCount,
    cases,
    failureExcerpt,
    summary,
  };
}

export function buildFixFailingTestPrompt(report: {
  readonly command: string;
  readonly failedTestName?: string;
  readonly failureExcerpt: string;
}): string {
  return [
    report.failedTestName
      ? `Fix the failing test \`${report.failedTestName}\` from \`${report.command}\`:`
      : `Fix the failing test suite from \`${report.command}\`:`,
    'Diagnose the root cause, apply a minimal fix without weakening assertions, and re-run the test to confirm it passes.',
    '```',
    report.failureExcerpt.trim().slice(0, 2600),
    '```',
  ].join('\n');
}
