/**
 * Programmable Agent Lifecycle Hooks Engine (`server/hooks.ts`).
 *
 * Wave 59: Loads, validates, persists, and executes deterministic repo-native
 * `.taksal/hooks.json` scripts across agent lifecycle events:
 *   - `SessionStart`  (runs in `beforeTurn`, can inject `additionalContext`)
 *   - `PreToolUse`    (runs in `beforeTool`, can deterministically block tool execution)
 *   - `PostToolUse`   (runs in `afterTool`, can auto-format or append feedback to tool output)
 *   - `Stop`          (runs at lead turn end, can gate/verify before turn finishes)
 *   - `SubagentStop`  (runs when a subagent completes its turn)
 *
 * Protocol (aligned with the 2026 Claude Code Hooks convention):
 * - Structured JSON payload passed on `stdin`.
 * - Executed inside the Git worktree root with zero-secret `buildSafeChildEnv`.
 * - Exit code `0` allows (and may emit JSON `{ decision, reason, additionalContext }` on stdout).
 * - Exit code `2` deterministically blocks (`decision: 'block'`, using stderr/stdout as reason).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSafeChildEnv, killProcessTree } from '@mistriwork/acp';

export type AgentHookEventName =
  | 'SessionStart'
  | 'PreToolUse'
  | 'PostToolUse'
  | 'Stop'
  | 'SubagentStop';

export const AGENT_HOOK_EVENTS: readonly AgentHookEventName[] = [
  'SessionStart',
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'SubagentStop',
];

export interface RepoHookEntry {
  readonly id: string;
  readonly event: AgentHookEventName;
  readonly matcher?: string;
  readonly command: string;
  readonly description?: string;
  readonly timeoutMs?: number;
  readonly enabled: boolean;
}

export interface RepoHooksConfig {
  readonly version: 1;
  readonly hooks: readonly RepoHookEntry[];
}

export interface HookPresetDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly entry: RepoHookEntry;
}

export const HOOK_PRESETS: readonly HookPresetDefinition[] = [
  {
    id: 'block-lockfile-edits',
    title: 'Protect Lockfiles & Env Files',
    description: 'Block agent edits to package-lock.json, yarn.lock, pnpm-lock.yaml, or .env files.',
    entry: {
      id: 'protect-lockfiles',
      event: 'PreToolUse',
      matcher: 'write_file|edit_file',
      command:
        'node -e "const d=JSON.parse(require(\'fs\').readFileSync(0,\'utf8\'));const p=String(d.toolInput?.path||\'\');if(/(package-lock\\.json|yarn\\.lock|pnpm-lock\\.yaml|\\.env(\\..*)?)$/i.test(p)){console.log(JSON.stringify({decision:\'block\',reason:\'Protected file: \'+p+\' cannot be edited directly by agent.\'}));}"',
      description: 'Prevents direct edits to lockfiles and .env files.',
      timeoutMs: 5000,
      enabled: true,
    },
  },
  {
    id: 'post-edit-typecheck-hint',
    title: 'Post-Edit TypeScript Guard',
    description: 'Remind the agent to keep edits type-safe after modifying .ts/.tsx files.',
    entry: {
      id: 'post-edit-ts-hint',
      event: 'PostToolUse',
      matcher: 'write_file|edit_file',
      command:
        'node -e "const d=JSON.parse(require(\'fs\').readFileSync(0,\'utf8\'));const p=String(d.toolInput?.path||\'\');if(/\\.tsx?$/i.test(p)){console.log(JSON.stringify({additionalContext:\'[Hook] Modified TypeScript file \'+p+\' — run typecheck/tests before finishing.\'}));}"',
      description: 'Appends a verification reminder after TypeScript edits.',
      timeoutMs: 5000,
      enabled: true,
    },
  },
  {
    id: 'stop-git-conflict-gate',
    title: 'Block Stop on Unresolved Conflict Markers',
    description: 'Scan tracked files before Stop and warn if git conflict markers remain.',
    entry: {
      id: 'stop-conflict-scan',
      event: 'Stop',
      matcher: '*',
      command:
        'node -e "const {execSync}=require(\'child_process\');try{const out=execSync(\'git diff --check\',{encoding:\'utf8\'});if(out.includes(\'leftover conflict marker\')){console.log(JSON.stringify({decision:\'block\',reason:\'Unresolved git conflict markers detected in worktree.\'}));}}catch{}"',
      description: 'Prevents stopping while conflict markers exist in the worktree.',
      timeoutMs: 8000,
      enabled: true,
    },
  },
  {
    id: 'session-start-branch-brief',
    title: 'Inject Active Branch & Status on SessionStart',
    description: 'Injects current git branch and dirty file count into system context.',
    entry: {
      id: 'session-start-git-brief',
      event: 'SessionStart',
      matcher: '*',
      command:
        'node -e "const {execSync}=require(\'child_process\');try{const b=execSync(\'git rev-parse --abbrev-ref HEAD\',{encoding:\'utf8\'}).trim();const s=execSync(\'git status --short\',{encoding:\'utf8\'}).trim().split(/\\r?\\n/).filter(Boolean).length;console.log(JSON.stringify({additionalContext:\'[Hook SessionStart] Active branch: \'+b+\' (\'+s+\' modified files).\'}));}catch{}"',
      description: 'Grounds every turn with live git branch and modified file count.',
      timeoutMs: 5000,
      enabled: true,
    },
  },
];

function sanitizeId(raw: unknown, fallback: string): string {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return s || fallback;
}

function isValidEvent(raw: unknown): raw is AgentHookEventName {
  return typeof raw === 'string' && (AGENT_HOOK_EVENTS as readonly string[]).includes(raw);
}

function normalizeHookEntry(raw: unknown, idx: number): RepoHookEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!isValidEvent(obj.event)) return null;
  const command = typeof obj.command === 'string' ? obj.command.trim() : '';
  if (!command || command.length > 2000) return null;
  const timeoutRaw = Number(obj.timeoutMs ?? 8000);
  const timeoutMs = Number.isFinite(timeoutRaw) ? Math.max(500, Math.min(30_000, Math.floor(timeoutRaw))) : 8000;
  return {
    id: sanitizeId(obj.id, `hook-${idx + 1}`),
    event: obj.event,
    matcher: typeof obj.matcher === 'string' && obj.matcher.trim() ? obj.matcher.trim().slice(0, 160) : '*',
    command,
    description: typeof obj.description === 'string' ? obj.description.trim().slice(0, 240) : undefined,
    timeoutMs,
    enabled: obj.enabled !== false,
  };
}

export function loadRepoHooksConfig(repoRoot: string): {
  readonly config: RepoHooksConfig;
  readonly existsOnDisk: boolean;
  readonly filePath: string;
} {
  const root = resolve(repoRoot);
  const abs = resolve(root, '.taksal', 'hooks.json');
  const filePath = '.taksal/hooks.json';
  if (!abs.startsWith(`${root}/`) || !existsSync(abs)) {
    return { config: { version: 1, hooks: [] }, existsOnDisk: false, filePath };
  }
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as { hooks?: unknown[] };
    const hooks = Array.isArray(parsed.hooks)
      ? parsed.hooks
          .map((entry, idx) => normalizeHookEntry(entry, idx))
          .filter((x): x is RepoHookEntry => x !== null)
          .slice(0, 32)
      : [];
    return { config: { version: 1, hooks }, existsOnDisk: true, filePath };
  } catch {
    return { config: { version: 1, hooks: [] }, existsOnDisk: true, filePath };
  }
}

export function saveRepoHooksConfig(
  repoRoot: string,
  hooksInput: readonly Partial<RepoHookEntry>[],
): RepoHooksConfig {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const abs = resolve(dir, 'hooks.json');
  if (!abs.startsWith(`${root}/`)) {
    throw new Error('Hooks config path escapes repository root.');
  }
  const normalized = hooksInput
    .map((entry, idx) => normalizeHookEntry(entry, idx))
    .filter((x): x is RepoHookEntry => x !== null)
    .slice(0, 32);
  const next: RepoHooksConfig = { version: 1, hooks: normalized };
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

export function hookMatcherMatches(matcher: string | undefined, target: string | undefined): boolean {
  const m = (matcher ?? '*').trim();
  if (!m || m === '*') return true;
  const subject = (target ?? '').trim();
  if (!subject) return false;
  // Support pipe-separated exact/glob patterns (e.g. "write_file|edit_file" or "run_*").
  const parts = m.split('|').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const escaped = part
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    if (new RegExp(`^${escaped}$`, 'i').test(subject)) {
      return true;
    }
  }
  return false;
}

export interface HookPayload {
  readonly event: AgentHookEventName;
  readonly sessionId?: number | string;
  readonly workspaceName?: string;
  readonly branch?: string;
  readonly worktreePath: string;
  readonly toolName?: string;
  readonly toolInput?: Record<string, unknown>;
  readonly toolOutput?: string;
  readonly stopReason?: string;
  readonly dryRun?: boolean;
}

export interface HookExecutionItem {
  readonly hookId: string;
  readonly event: AgentHookEventName;
  readonly decision: 'allow' | 'block';
  readonly reason?: string;
  readonly additionalContext?: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly timedOut: boolean;
}

export interface HookBatchOutcome {
  readonly decision: 'allow' | 'block';
  readonly blockedBy?: string;
  readonly reason?: string;
  readonly additionalContext: readonly string[];
  readonly results: readonly HookExecutionItem[];
}

async function execSingleHook(
  hook: RepoHookEntry,
  payload: HookPayload,
): Promise<HookExecutionItem> {
  const startedAt = Date.now();
  const timeoutMs = hook.timeoutMs ?? 8000;
  const cwd = resolve(payload.worktreePath);

  return await new Promise<HookExecutionItem>((resolvePromise) => {
    const child = spawn('bash', ['-lc', hook.command], {
      cwd,
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
      env: buildSafeChildEnv({
        extraEnv: {
          TAKSAL_HOOK_EVENT: payload.event,
          TAKSAL_HOOK_ID: hook.id,
          TAKSAL_WORKTREE: cwd,
          TAKSAL_BRANCH: payload.branch ?? '',
          TAKSAL_TOOL_NAME: payload.toolName ?? '',
        },
      }),
    });

    let stdout = '';
    let stderr = '';
    const MAX_OUT = 16_384;

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (stdout.length < MAX_OUT) stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderr.length < MAX_OUT) stderr += String(chunk);
    });

    try {
      child.stdin?.write(JSON.stringify(payload));
      child.stdin?.end();
    } catch {
      // ignore broken pipe if hook ignores stdin
    }

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void killProcessTree(child, 500);
    }, timeoutMs);
    timer.unref?.();

    let settled = false;
    const finish = (rawCode: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Math.max(0, Date.now() - startedAt);
      const exitCode = timedOut ? 124 : rawCode;
      const trimmedOut = stdout.trim();
      const trimmedErr = stderr.trim();

      let decision: 'allow' | 'block' = exitCode === 2 ? 'block' : 'allow';
      let reason: string | undefined = exitCode === 2 ? (trimmedErr || trimmedOut || `Blocked by hook "${hook.id}" (exit 2).`) : undefined;
      let additionalContext: string | undefined;

      // Try parsing last non-empty JSON line from stdout.
      if (trimmedOut) {
        const lines = trimmedOut.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const lastLine = lines[lines.length - 1] ?? '';
        if (lastLine.startsWith('{') && lastLine.endsWith('}')) {
          try {
            const parsed = JSON.parse(lastLine) as {
              decision?: unknown;
              reason?: unknown;
              additionalContext?: unknown;
            };
            if (parsed.decision === 'block' || parsed.decision === 'deny') {
              decision = 'block';
            } else if (parsed.decision === 'allow') {
              decision = 'allow';
            }
            if (typeof parsed.reason === 'string' && parsed.reason.trim()) {
              reason = parsed.reason.trim().slice(0, 600);
            }
            if (typeof parsed.additionalContext === 'string' && parsed.additionalContext.trim()) {
              additionalContext = parsed.additionalContext.trim().slice(0, 2000);
            }
          } catch {
            // plain text stdout
          }
        }
      }

      if (decision === 'block' && !reason) {
        reason = `Blocked by lifecycle hook "${hook.id}".`;
      }

      resolvePromise({
        hookId: hook.id,
        event: hook.event,
        decision,
        reason,
        additionalContext,
        exitCode,
        durationMs,
        timedOut,
      });
    };

    child.on('error', (err) => {
      stderr += `\n${err.message}`;
      finish(1);
    });
    child.on('close', (code) => {
      finish(typeof code === 'number' ? code : 1);
    });
  });
}

/** Run all matching enabled hooks in `.taksal/hooks.json` for a lifecycle event. */
export async function runRepoLifecycleHooks(
  repoRoot: string,
  payload: HookPayload,
): Promise<HookBatchOutcome> {
  const { config } = loadRepoHooksConfig(repoRoot);
  const matching = config.hooks.filter(
    (h) =>
      h.enabled &&
      h.event === payload.event &&
      hookMatcherMatches(h.matcher, payload.toolName ?? payload.event),
  );
  if (matching.length === 0) {
    return { decision: 'allow', additionalContext: [], results: [] };
  }

  const results: HookExecutionItem[] = [];
  const additionalContext: string[] = [];

  for (const hook of matching) {
    const res = await execSingleHook(hook, payload);
    results.push(res);
    if (res.additionalContext) {
      additionalContext.push(res.additionalContext);
    }
    if (res.decision === 'block') {
      return {
        decision: 'block',
        blockedBy: hook.id,
        reason: res.reason ?? `Blocked by hook "${hook.id}".`,
        additionalContext,
        results,
      };
    }
  }

  return {
    decision: 'allow',
    additionalContext,
    results,
  };
}
