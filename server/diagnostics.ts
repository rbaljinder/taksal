/**
 * Worktree Code Diagnostics Engine (`server/diagnostics.ts`).
 *
 * Wave 35:
 * - Auto-detects repo typecheck/lint checks (`.taksal/checks.json`, `package.json`, `tsconfig.json`, `Cargo.toml`, `go.mod`).
 * - Executes inside the isolated Git worktree using `@mistriwork/acp` `buildSafeChildEnv` (zero-secret env).
 * - Parses structured `file:line:col` errors & warnings (TypeScript, Mistri, ESLint, Go, Rust) for clickable IDE jumps
 *   and 1-click "Fix All with Agent".
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { buildSafeChildEnv } from '@mistriwork/acp';

const execFileAsync = promisify(execFile);

export interface WorktreeDiagnosticItem {
  readonly file: string;
  readonly line: number;
  readonly col?: number;
  readonly severity: 'error' | 'warning';
  readonly code?: string;
  readonly message: string;
}

export interface WorktreeDiagnosticsReport {
  readonly ok: boolean;
  readonly command: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly items: readonly WorktreeDiagnosticItem[];
  readonly summary: string;
}

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
}

/**
 * Parse TypeScript, Mistri, ESLint, Go, or Rust diagnostic output into structured file/line entries.
 */
export function parseDiagnosticOutput(rawOutput: string, maxItems = 60): readonly WorktreeDiagnosticItem[] {
  const clean = stripAnsi(rawOutput || '');
  const lines = clean.split(/\r?\n/);
  const items: WorktreeDiagnosticItem[] = [];
  const seen = new Set<string>();

  const pushItem = (item: WorktreeDiagnosticItem) => {
    const file = item.file.replace(/^\.\//, '').trim();
    if (!file || file.includes('node_modules/') || item.line <= 0) return;
    const key = `${file}:${item.line}:${item.message.slice(0, 80)}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ ...item, file, message: item.message.trim().slice(0, 220) });
  };

  for (const rawLine of lines) {
    if (items.length >= maxItems) break;
    const line = rawLine.trim();
    if (!line) continue;

    // 1. Mistri check brief format: "TS2339 commands.ts:8113 Property 'name' does not exist..."
    let m = line.match(/^(TS\d+)\s+([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?\s+(.+)$/);
    if (m) {
      pushItem({
        code: m[1],
        file: m[2]!,
        line: Number(m[3]),
        ...(m[4] ? { col: Number(m[4]) } : {}),
        severity: 'error',
        message: m[5]!,
      });
      continue;
    }

    // 2. TypeScript default format: "src/app.ts(12,5): error TS2322: Type ..."
    m = line.match(/^([A-Za-z0-9_./-]+\.[A-Za-z0-9]+)\((\d+),(\d+)\):\s*(error|warning)\s*(TS\d+)?:\s*(.+)$/i);
    if (m) {
      pushItem({
        file: m[1]!,
        line: Number(m[2]),
        col: Number(m[3]),
        severity: m[4]!.toLowerCase() === 'warning' ? 'warning' : 'error',
        ...(m[5] ? { code: m[5] } : {}),
        message: m[6]!,
      });
      continue;
    }

    // 3. Pretty tsc / ESLint / Go / Rust format: "src/app.ts:12:5 - error TS2322: ..." or "src/app.ts:12:5: warning: ..."
    m = line.match(
      /^([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?\s*(?:-|:)\s*(?:(error|warning)\s*)?(?:(TS\d+|[a-z0-9/@-]+):?\s+)?(.+)$/i,
    );
    if (m) {
      const sevText = (m[4] ?? '').toLowerCase();
      const msg = m[6] ?? '';
      if (sevText || m[5]?.startsWith('TS') || /\berror\b|\bwarning\b|\bcannot\b|\bundefined\b/i.test(msg)) {
        pushItem({
          file: m[1]!,
          line: Number(m[2]),
          ...(m[3] ? { col: Number(m[3]) } : {}),
          severity: sevText === 'warning' ? 'warning' : 'error',
          ...(m[5] ? { code: m[5] } : {}),
          message: msg,
        });
      }
    }
  }

  return items.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    return a.file.localeCompare(b.file) || a.line - b.line;
  });
}

export function detectDiagnosticCommand(worktreePath: string): { readonly label: string; readonly command: string } | null {
  const customChecksPath = join(worktreePath, '.taksal', 'checks.json');
  if (existsSync(customChecksPath)) {
    try {
      const parsed = JSON.parse(readFileSync(customChecksPath, 'utf8')) as { command?: string };
      if (typeof parsed.command === 'string' && parsed.command.trim()) {
        return { label: '.taksal/checks.json', command: parsed.command.trim() };
      }
    } catch {
      // fall through
    }
  }

  const pkgPath = join(worktreePath, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { scripts?: Record<string, string> };
      const scripts = pkg.scripts ?? {};
      for (const name of ['typecheck', 'check:types', 'check:all', 'check', 'lint']) {
        if (scripts[name]) {
          return { label: `npm run ${name}`, command: `npm run ${name}` };
        }
      }
    } catch {
      // fall through
    }
  }

  if (existsSync(join(worktreePath, 'tsconfig.json'))) {
    return { label: 'tsc --noEmit', command: 'npx --no-install tsc --noEmit' };
  }
  if (existsSync(join(worktreePath, 'Cargo.toml'))) {
    return { label: 'cargo check', command: 'cargo check --message-format=short' };
  }
  if (existsSync(join(worktreePath, 'go.mod'))) {
    return { label: 'go vet', command: 'go vet ./...' };
  }
  return null;
}

/**
 * Run detected (or overridden) typecheck/lint command inside the worktree with zero-secret env.
 */
export async function runWorktreeDiagnostics(
  worktreePath: string,
  commandOverride?: string,
): Promise<WorktreeDiagnosticsReport> {
  const detected = detectDiagnosticCommand(worktreePath);
  const command = commandOverride?.trim() || detected?.command || '';
  if (!command) {
    return {
      ok: true,
      command: 'none',
      exitCode: 0,
      durationMs: 0,
      errorCount: 0,
      warningCount: 0,
      items: [],
      summary: 'No typecheck/lint script detected in repository (add package.json typecheck or .taksal/checks.json).',
    };
  }

  const started = Date.now();
  let exitCode = 0;
  let combined = '';
  try {
    const out = await execFileAsync('bash', ['-lc', command], {
      cwd: worktreePath,
      env: buildSafeChildEnv(process.env),
      timeout: 35_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    combined = `${out.stdout ?? ''}\n${out.stderr ?? ''}`;
  } catch (err: unknown) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    exitCode = typeof e.code === 'number' ? e.code : 1;
    combined = `${e.stdout ?? ''}\n${e.stderr ?? ''}\n${e.message ?? ''}`;
  }

  const durationMs = Math.max(0, Date.now() - started);
  const items = parseDiagnosticOutput(combined);
  const errorCount = items.filter((i) => i.severity === 'error').length;
  const warningCount = items.filter((i) => i.severity === 'warning').length;
  const ok = exitCode === 0 && errorCount === 0;

  const summary = ok
    ? `Diagnostics clean (${command} · ${durationMs}ms${warningCount > 0 ? ` · ${warningCount} warning(s)` : ''}).`
    : `${errorCount || 1} diagnostic error(s)${warningCount > 0 ? `, ${warningCount} warning(s)` : ''} from \`${command}\` (exit ${exitCode}).`;

  return {
    ok,
    command,
    exitCode,
    durationMs,
    errorCount,
    warningCount,
    items,
    summary,
  };
}
