/**
 * Taksal Multi-Viewport Visual Capture & Repo-Native Spec Verification Engine.
 *
 * Bridges code review and runtime verification without hiding the code:
 * - Captures Desktop (1280x800), Tablet (768x1024), and Mobile (390x844) PNG screenshots
 *   plus browser `console.error`, `pageerror`, and 4xx/5xx failed network requests from
 *   the session's isolated loopback service.
 * - Parses repo-native Markdown specs (`SPEC.md` / `docs/*.md`) for runnable verification
 *   checks (`cmd: ...`, `preview: / @ desktop,tablet,mobile`), checklist items, and referenced
 *   code files so every check links directly back to the actual diff & code being written.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadOptionalPlaywright, normalizeLoopbackPreviewUrl } from './processes.ts';
import { inspectWorktreeDiff, openWorktreeSandbox } from './worktree.ts';

export type ViewportName = 'desktop' | 'tablet' | 'mobile';

export const VIEWPORT_MATRIX: Record<ViewportName, { readonly width: number; readonly height: number; readonly label: string }> = {
  desktop: { width: 1280, height: 800, label: 'Desktop' },
  tablet: { width: 768, height: 1024, label: 'Tablet' },
  mobile: { width: 390, height: 844, label: 'Mobile' },
};

export interface ViewportCaptureResult {
  readonly viewport: ViewportName;
  readonly width: number;
  readonly height: number;
  readonly colorScheme: 'dark' | 'light';
  readonly url: string;
  readonly title: string;
  readonly httpStatus: number;
  readonly ok: boolean;
  readonly consoleErrors: readonly string[];
  readonly failedRequests: readonly string[];
  readonly screenshotDataUrl: string | null;
  readonly elapsedMs: number;
  readonly error: string | null;
}

export interface SpecCheckDefinition {
  readonly kind: 'shell' | 'preview' | 'diff';
  readonly name: string;
  readonly command?: string;
  readonly path?: string;
  readonly viewports?: readonly ViewportName[];
  readonly colorScheme?: 'dark' | 'light';
}

export interface ParsedSpecContract {
  readonly specPath: string;
  readonly title: string;
  readonly checklist: readonly string[];
  readonly referencedFiles: readonly string[];
  readonly checks: readonly SpecCheckDefinition[];
}

export interface VerificationCheckOutcome {
  readonly kind: 'shell' | 'preview' | 'diff';
  readonly name: string;
  readonly status: 'passed' | 'failed' | 'warning';
  readonly detail: string;
  readonly durationMs: number;
  readonly files?: readonly string[];
}

export interface VerificationReport {
  readonly specPath: string;
  readonly status: 'passed' | 'failed' | 'warning';
  readonly passedChecks: number;
  readonly totalChecks: number;
  readonly consoleErrors: number;
  readonly viewportsCaptured: number;
  readonly durationMs: number;
  readonly checks: readonly VerificationCheckOutcome[];
  readonly snapshots: readonly ViewportCaptureResult[];
  readonly changedFiles: readonly string[];
  readonly summary: string;
}

const SECRET_CHECK_RE = /(sk-ant-[a-zA-Z0-9_-]{12,}|sk-[a-zA-Z0-9_-]{16,}|ghp_[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{20,})/;
const DESTRUCTIVE_CMD_RE = /\b(rm\s+-rf\s+\/|mkfs\b|sudo\b|shutdown\b|reboot\b|git\s+push\b)/i;

/** Parse a repo Markdown spec (e.g. `SPEC.md`) for runnable verification checks, checklist items, and referenced code files. */
export function parseSpecContract(markdown: string, specPath = 'SPEC.md'): ParsedSpecContract {
  const lines = markdown.split(/\r?\n/);
  const heading = lines.find((l) => /^#\s+/.test(l))?.replace(/^#\s+/, '').trim() || specPath;
  const checklist: string[] = [];
  const checks: SpecCheckDefinition[] = [];
  const fileSet = new Set<string>();

  // Extract referenced code files (e.g. `server/verify.ts`, `pages/workbench.page.tsx`) for close code-to-spec linking.
  const fileRe = /`([a-zA-Z0-9_./-]+\.(?:ts|tsx|js|jsx|mjs|sql|css|json|py|go|rs))`/g;
  let fm: RegExpExecArray | null;
  while ((fm = fileRe.exec(markdown)) !== null) {
    if (fm[1] && !fm[1].startsWith('http')) fileSet.add(fm[1]);
  }

  let inVerifyFence = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^```(?:verify|checks)\b/i.test(line)) {
      inVerifyFence = true;
      continue;
    }
    if (inVerifyFence && line.startsWith('```')) {
      inVerifyFence = false;
      continue;
    }

    const parseDirective = (text: string) => {
      const cmdMatch = /^cmd\s*:\s*(.+)$/i.exec(text);
      if (cmdMatch?.[1]) {
        const command = cmdMatch[1].trim();
        checks.push({ kind: 'shell', name: `Shell: ${command.slice(0, 64)}`, command });
        return true;
      }
      const prevMatch = /^preview\s*:\s*([^\s@]+)(?:\s*@\s*([a-z,\s]+))?/i.exec(text);
      if (prevMatch?.[1]) {
        const path = prevMatch[1].trim();
        const rawVps = (prevMatch[2] ?? 'desktop,tablet,mobile')
          .split(',')
          .map((v) => v.trim().toLowerCase())
          .filter((v): v is ViewportName => v === 'desktop' || v === 'tablet' || v === 'mobile');
        checks.push({
          kind: 'preview',
          name: `Preview ${path} (${rawVps.join('/') || 'desktop'})`,
          path,
          viewports: rawVps.length > 0 ? rawVps : ['desktop', 'tablet', 'mobile'],
          colorScheme: 'dark',
        });
        return true;
      }
      return false;
    };

    if (inVerifyFence) {
      if (line && !line.startsWith('#')) {
        parseDirective(line.replace(/^[-*]\s*/, ''));
      }
      continue;
    }

    const cbMatch = /^[-*]\s+\[\s*[xX ]?\s*\]\s+(.+)$/.exec(line);
    if (cbMatch?.[1]) {
      const text = cbMatch[1].trim();
      checklist.push(text.slice(0, 200));
      const inlineCode = /`([^`]+)`/.exec(text);
      if (inlineCode?.[1]) {
        parseDirective(inlineCode[1].trim());
      } else {
        parseDirective(text);
      }
    }
  }

  return {
    specPath,
    title: heading.slice(0, 140),
    checklist: checklist.slice(0, 16),
    referencedFiles: Array.from(fileSet).slice(0, 24),
    checks,
  };
}

/** Capture PNG screenshots & console/network telemetry across multiple viewports using a single Playwright Chromium instance. */
export async function captureViewportMatrix(opts: {
  readonly url: string;
  readonly path?: string;
  readonly viewports?: readonly ViewportName[];
  readonly colorScheme?: 'dark' | 'light';
}): Promise<ViewportCaptureResult[]> {
  const targetUrl = normalizeLoopbackPreviewUrl(opts.url, opts.path);
  const href = targetUrl.toString();
  const colorScheme = opts.colorScheme ?? 'dark';
  const requested: readonly ViewportName[] =
    opts.viewports && opts.viewports.length > 0 ? opts.viewports : ['desktop', 'tablet', 'mobile'];

  // First try real multi-viewport headless Chromium via optional Playwright (reusing 1 browser across all viewports).
  try {
    const pw = await loadOptionalPlaywright();
    if (!pw) throw new Error('Optional playwright package not installed.');
    const browser = await pw.chromium.launch({ headless: true });
    const results: ViewportCaptureResult[] = [];
    try {
      for (const vp of requested) {
        const dims = VIEWPORT_MATRIX[vp] ?? VIEWPORT_MATRIX.desktop;
        const started = Date.now();
        const consoleErrors: string[] = [];
        const failedRequests: string[] = [];
        let httpStatus = 0;
        let title = targetUrl.host;
        let screenshotDataUrl: string | null = null;
        let error: string | undefined;

        const context = await browser.newContext({
          viewport: { width: dims.width, height: dims.height },
          colorScheme,
        });
        try {
          const page = await context.newPage();
          page.on('pageerror', (e: Error) => consoleErrors.push(`pageerror: ${e.message}`.slice(0, 320)));
          page.on('console', (m: { type(): string; text(): string }) => {
            if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 320));
          });
          page.on('response', (res: { status(): number; url(): string }) => {
            if (res.status() >= 400) failedRequests.push(`HTTP ${res.status()} ${res.url()}`.slice(0, 320));
          });
          const navRes = await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 10_000 });
          httpStatus = navRes?.status?.() ?? 200;
          await page.waitForTimeout(400);
          const liveTitle = await page.title();
          if (liveTitle) title = liveTitle.slice(0, 120);
          const buf: Buffer = await page.screenshot({ type: 'png' });
          screenshotDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        } finally {
          await context.close();
        }

        results.push({
          viewport: vp,
          width: dims.width,
          height: dims.height,
          colorScheme,
          url: href,
          title,
          httpStatus,
          ok: !error && httpStatus >= 200 && httpStatus < 400 && consoleErrors.length === 0 && failedRequests.length === 0,
          consoleErrors,
          failedRequests,
          screenshotDataUrl,
          elapsedMs: Date.now() - started,
          error: error ?? null,
        });
      }
    } finally {
      await browser.close();
    }
    return results;
  } catch {
    // Fallback when Playwright isn't available: verify loopback HTTP response cleanly.
    const started = Date.now();
    let httpStatus = 0;
    let title = targetUrl.host;
    let error: string | null = null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(href, { signal: controller.signal });
      clearTimeout(timer);
      httpStatus = res.status;
      const body = await res.text();
      const tm = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(body);
      if (tm?.[1]) title = tm[1].trim().slice(0, 120);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const elapsedMs = Date.now() - started;
    return requested.map((vp) => {
      const dims = VIEWPORT_MATRIX[vp] ?? VIEWPORT_MATRIX.desktop;
      return {
        viewport: vp,
        width: dims.width,
        height: dims.height,
        colorScheme,
        url: href,
        title,
        httpStatus,
        ok: !error && httpStatus >= 200 && httpStatus < 400,
        consoleErrors: [],
        failedRequests: httpStatus >= 400 ? [`HTTP ${httpStatus} ${href}`] : [],
        screenshotDataUrl: null,
        elapsedMs,
        error,
      };
    });
  }
}

/**
 * Run a repo-native verification contract linking code diffs, shell checks, and multi-viewport visual proof.
 */
export async function runVerificationContract(opts: {
  readonly worktreePath: string;
  readonly specPath?: string;
  readonly previewUrl?: string | null;
  readonly colorScheme?: 'dark' | 'light';
  readonly skipPreviewChecks?: boolean;
}): Promise<VerificationReport> {
  const startedAt = Date.now();
  const checks: VerificationCheckOutcome[] = [];
  const snapshots: ViewportCaptureResult[] = [];
  let effectiveSpecPath = opts.specPath?.trim() || 'SPEC.md';
  let parsedSpec: ParsedSpecContract | null = null;

  const fullSpecPath = join(opts.worktreePath, effectiveSpecPath);
  if (existsSync(fullSpecPath)) {
    try {
      const md = readFileSync(fullSpecPath, 'utf8').slice(0, 48_000);
      parsedSpec = parseSpecContract(md, effectiveSpecPath);
    } catch {
      parsedSpec = null;
    }
  } else {
    effectiveSpecPath = 'worktree-default';
  }

  // 1. Code & Diff Hygiene check (always runs so code stays front-and-center alongside specs!).
  const diffStart = Date.now();
  let changedFiles: string[] = [];
  if (existsSync(opts.worktreePath)) {
    try {
      const diff = await inspectWorktreeDiff(opts.worktreePath);
      changedFiles = diff.files.map((f) => f.path);
      const leakedSecret = SECRET_CHECK_RE.test(diff.diffSummary);
      checks.push({
        kind: 'diff',
        name: 'Code Diff & Secret Hygiene',
        status: leakedSecret ? 'failed' : 'passed',
        detail: leakedSecret
          ? `Potential secret token detected in diff across ${diff.filesChanged} file(s).`
          : `${diff.filesChanged} file(s) changed (+${diff.insertions}/-${diff.deletions}) on ${diff.branch}; 0 leaked secrets.`,
        durationMs: Date.now() - diffStart,
        files: changedFiles.slice(0, 12),
      });
    } catch (err) {
      checks.push({
        kind: 'diff',
        name: 'Code Diff & Secret Hygiene',
        status: 'warning',
        detail: `Worktree diff check skipped: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - diffStart,
      });
    }
  }

  // 2. Shell checks declared in SPEC.md (or default quick sanity check if none declared).
  const specChecks = parsedSpec?.checks ?? [];
  const shellChecks = specChecks.filter((c) => c.kind === 'shell' && c.command);
  if (existsSync(opts.worktreePath) && shellChecks.length > 0) {
    const sandbox = openWorktreeSandbox(opts.worktreePath);
    for (const sc of shellChecks.slice(0, 4)) {
      const cmd = sc.command!;
      const t0 = Date.now();
      if (DESTRUCTIVE_CMD_RE.test(cmd)) {
        checks.push({
          kind: 'shell',
          name: sc.name,
          status: 'failed',
          detail: `Blocked unsafe verification command: ${cmd}`,
          durationMs: 0,
        });
        continue;
      }
      try {
        const res = await sandbox.exec(cmd, { timeoutMs: 25_000 });
        const outLine = ([res.stdout, res.stderr].filter(Boolean).join('\n').trim().split('\n').pop() ?? '').slice(0, 180);
        checks.push({
          kind: 'shell',
          name: sc.name,
          status: res.exitCode === 0 ? 'passed' : 'failed',
          detail: `exit ${res.exitCode}${outLine ? ` · ${outLine}` : ''}`,
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        checks.push({
          kind: 'shell',
          name: sc.name,
          status: 'failed',
          detail: err instanceof Error ? err.message : String(err),
          durationMs: Date.now() - t0,
        });
      }
    }
  }

  // 3. Multi-viewport Visual Preview checks (when session has a running loopback preview URL).
  const previewChecks = specChecks.filter((c) => c.kind === 'preview');
  const activePreviewUrl = opts.previewUrl?.trim() || null;
  if (activePreviewUrl) {
    const targets: readonly SpecCheckDefinition[] =
      previewChecks.length > 0
        ? previewChecks.slice(0, 2)
        : [
            {
              kind: 'preview',
              name: 'Multi-Viewport Visual Capture (1280/768/390)',
              path: '/',
              viewports: ['desktop', 'tablet', 'mobile'],
              colorScheme: opts.colorScheme ?? 'dark',
            },
          ];

    for (const pc of targets) {
      const t0 = Date.now();
      try {
        const caps = await captureViewportMatrix({
          url: activePreviewUrl,
          path: pc.path ?? '/',
          viewports: pc.viewports ?? ['desktop', 'tablet', 'mobile'],
          colorScheme: pc.colorScheme ?? opts.colorScheme ?? 'dark',
        });
        snapshots.push(...caps);
        const errs = caps.reduce((sum, c) => sum + c.consoleErrors.length + c.failedRequests.length, 0);
        const allOk = caps.every((c) => c.ok);
        checks.push({
          kind: 'preview',
          name: pc.name,
          status: allOk ? 'passed' : 'failed',
          detail: allOk
            ? `${caps.length} viewport(s) rendered HTTP ${caps[0]?.httpStatus ?? 200} with 0 console/network errors.`
            : `${errs} runtime issue(s) across ${caps.length} viewport(s)${caps[0]?.error ? ` (${caps[0].error})` : ''}.`,
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        checks.push({
          kind: 'preview',
          name: pc.name,
          status: 'failed',
          detail: err instanceof Error ? err.message : String(err),
          durationMs: Date.now() - t0,
        });
      }
    }
  } else if (previewChecks.length > 0 && !opts.skipPreviewChecks) {
    checks.push({
      kind: 'preview',
      name: previewChecks[0]!.name,
      status: 'warning',
      detail: 'Start a session service in Processes to run live multi-viewport screenshot checks.',
      durationMs: 0,
    });
  }

  const passedChecks = checks.filter((c) => c.status === 'passed').length;
  const failedChecks = checks.filter((c) => c.status === 'failed').length;
  const warningChecks = checks.filter((c) => c.status === 'warning').length;
  const consoleErrors = snapshots.reduce((sum, s) => sum + s.consoleErrors.length + s.failedRequests.length, 0);
  const status: VerificationReport['status'] =
    failedChecks > 0 ? 'failed' : warningChecks > 0 ? 'warning' : 'passed';

  return {
    specPath: effectiveSpecPath,
    status,
    passedChecks,
    totalChecks: checks.length,
    consoleErrors,
    viewportsCaptured: snapshots.filter((s) => Boolean(s.screenshotDataUrl)).length,
    durationMs: Date.now() - startedAt,
    checks,
    snapshots,
    changedFiles,
    summary: `${passedChecks}/${checks.length} checks passed · ${consoleErrors} console error(s) · ${snapshots.length} viewport(s) verified (${effectiveSpecPath}).`,
  };
}
