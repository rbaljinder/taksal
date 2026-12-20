/**
 * Taksal ACP v1 Binary Discovery, Runtime Factory & Session Pool (`server/agentAcpBridge.ts`).
 *
 * Extracted cleanly in Wave 117 from `server/agent.ts`.
 */
import { accessSync, constants as fsConstants } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  claudeCodeAcp,
  codexAcp,
  createAcpAgentRuntime,
  geminiAcp,
  type AcpAgentRuntime,
} from '@mistriwork/acp';
import type { RunAgentOptions } from '@mistriwork/mistri/agents';
import { buildAcpSelfMcpConfig } from './selfMcp.ts';
import type { RuntimeKind } from './agent.ts';

const BUNDLED_BIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../node_modules/.bin');

const MACOS_KEYCHAIN_ENV = ['SECURITYSESSIONID', '__CF_USER_TEXT_ENCODING'] as const;

export const ACP_BINARY_BY_KIND: Record<
  Exclude<RuntimeKind, 'native'>,
  {
    readonly bin: string;
    readonly label: string;
    readonly loginHint: string;
    readonly installHint: string;
    readonly passThroughEnv: readonly string[];
  }
> = {
  acp_claude: {
    bin: 'claude-agent-acp',
    label: 'Claude Code ACP',
    loginHint: 'Run "claude login" once in your terminal (or export ANTHROPIC_API_KEY and restart Taksal), then send your message again.',
    installHint: 'npm install -g @agentclientprotocol/claude-agent-acp',
    passThroughEnv: [
      'ANTHROPIC_API_KEY',
      'ANTHROPIC_AUTH_TOKEN',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'CLAUDE_CONFIG_DIR',
      'CLAUDE_CODE_USE_BEDROCK',
      'CLAUDE_CODE_USE_VERTEX',
      'CLAUDE_CODE_USE_FOUNDRY',
      ...MACOS_KEYCHAIN_ENV,
    ],
  },
  acp_codex: {
    bin: 'codex-acp',
    label: 'OpenAI Codex ACP',
    loginHint: 'Run "codex login" once in your terminal (or export OPENAI_API_KEY and restart Taksal), then send your message again.',
    installHint: 'npm install -g @agentclientprotocol/codex-acp',
    passThroughEnv: ['OPENAI_API_KEY', 'CODEX_HOME', ...MACOS_KEYCHAIN_ENV],
  },
  acp_gemini: {
    bin: 'gemini',
    label: 'Gemini CLI ACP',
    loginHint: 'Run "npx gemini" once in your terminal to sign in with Google (or export GEMINI_API_KEY and restart Taksal), then send your message again.',
    installHint: 'npm install -g @google/gemini-cli',
    passThroughEnv: [
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
      'GOOGLE_CLOUD_PROJECT',
      'GOOGLE_CLOUD_LOCATION',
      'GOOGLE_GENAI_USE_VERTEXAI',
      ...MACOS_KEYCHAIN_ENV,
    ],
  },
  acp_custom: {
    bin: 'claude-agent-acp',
    label: 'Custom ACP Harness',
    loginHint: 'Sign in to your ACP CLI or export its API key and restart Taksal.',
    installHint: 'npm install -g @agentclientprotocol/claude-agent-acp',
    passThroughEnv: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CONFIG_DIR', ...MACOS_KEYCHAIN_ENV],
  },
};

function findExecutableInDirs(binName: string, dirs: readonly string[]): string | null {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, `${binName}${ext}`);
      try {
        accessSync(candidate, fsConstants.X_OK);
        return candidate;
      } catch {
        // continue searching
      }
    }
  }
  return null;
}

/**
 * Pre-flight check whether the ACP CLI binary exists in Taksal's bundled `node_modules/.bin`
 * or on `PATH`. Prevents `@mistriwork/acp` from emitting an unhandled `ChildProcess` `ENOENT`
 * error event when an ACP CLI is missing, and ensures bundled harnesses work even when
 * `node_modules/.bin` is not on the user's global `PATH`.
 */
export function resolveAcpBinaryAvailability(
  runtimeKind: Exclude<RuntimeKind, 'native'>,
  envPath?: string,
): {
  readonly available: boolean;
  readonly bundled: boolean;
  readonly binary: string;
  readonly resolvedPath: string | null;
  readonly installHint: string;
} {
  const spec = ACP_BINARY_BY_KIND[runtimeKind];
  // When caller passes an explicit envPath (e.g. '' in tests), check ONLY that path.
  if (envPath !== undefined) {
    const dirs = envPath.split(delimiter).filter(Boolean);
    const found = findExecutableInDirs(spec.bin, dirs);
    return {
      available: Boolean(found),
      bundled: false,
      binary: spec.bin,
      resolvedPath: found,
      installHint: spec.installHint,
    };
  }

  // Prefer Taksal's bundled harness binary first, then fall back to global PATH.
  const bundledHit = findExecutableInDirs(spec.bin, [BUNDLED_BIN_DIR]);
  if (bundledHit) {
    return {
      available: true,
      bundled: true,
      binary: spec.bin,
      resolvedPath: bundledHit,
      installHint: spec.installHint,
    };
  }

  const globalHit = findExecutableInDirs(spec.bin, (process.env.PATH ?? '').split(delimiter).filter(Boolean));
  return {
    available: Boolean(globalHit),
    bundled: false,
    binary: spec.bin,
    resolvedPath: globalHit,
    installHint: spec.installHint,
  };
}

/**
 * Instantiate an ACP v1 external coding-agent runtime from `@mistriwork/acp`
 * (`claudeCodeAcp`, `codexAcp`, `geminiAcp`) using Taksal's bundled harness binary when
 * available, with Taksal Self-MCP automatically injected via loopback `mcpServers` + `extraEnv`.
 */
export function createAcpRuntimeForKind(
  runtimeKind: Exclude<RuntimeKind, 'native'>,
  worktreePath: string,
  options?: {
    readonly sessionId?: number | string | null;
    readonly baseUrl?: string;
    readonly injectSelfMcp?: boolean;
  },
): AcpAgentRuntime {
  const spec = ACP_BINARY_BY_KIND[runtimeKind];
  const check = resolveAcpBinaryAvailability(runtimeKind);
  const selfMcp =
    options?.injectSelfMcp === false
      ? null
      : buildAcpSelfMcpConfig({
          baseUrl: options?.baseUrl,
          sessionId: options?.sessionId,
        });

  const shared = {
    cwd: worktreePath,
    ...(check.resolvedPath ? { command: check.resolvedPath } : {}),
    passThroughEnv: [...spec.passThroughEnv],
    ...(selfMcp ? { mcpServers: selfMcp.mcpServers, extraEnv: selfMcp.extraEnv } : {}),
  };

  switch (runtimeKind) {
    case 'acp_claude':
      return claudeCodeAcp(shared);
    case 'acp_codex':
      return codexAcp(shared);
    case 'acp_gemini': {
      // Explicitly pick oauth-personal when GEMINI_API_KEY is absent so Gemini CLI uses
      // the user's Google CLI login instead of failing with "Gemini API key is missing".
      const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim());
      if (!hasGeminiKey) {
        return createAcpAgentRuntime({
          id: 'gemini',
          command: check.resolvedPath ?? 'gemini',
          args: ['--acp'],
          defaultCwd: worktreePath,
          authMethodId: 'oauth-personal',
          passThroughEnv: [...spec.passThroughEnv],
          ...(selfMcp ? { mcpServers: selfMcp.mcpServers, extraEnv: selfMcp.extraEnv } : {}),
        });
      }
      return geminiAcp(shared);
    }
    case 'acp_custom':
      return claudeCodeAcp({ id: 'taksal-custom-acp', ...shared });
  }
}

/**
 * Build a compact, bounded multi-turn prompt for a freshly booted ACP session when the
 * thread already has prior turns in SQLite (e.g., after a server restart or idle eviction).
 */
export function buildAcpPromptWithHistory(
  prompt: string,
  history?: RunAgentOptions['history'],
  maxTurns = 6,
  maxChars = 6000,
): string {
  if (!history || history.length === 0) return prompt;
  const lines: string[] = [];
  for (const msg of history.slice(-maxTurns * 2)) {
    const role = msg.role === 'user' ? 'User' : msg.role === 'assistant' ? 'Assistant' : null;
    if (!role) continue;
    const raw =
      typeof msg.content === 'string'
        ? msg.content
        : Array.isArray(msg.content)
          ? msg.content
              .map((b) => (b && typeof b === 'object' && 'text' in b && typeof b.text === 'string' ? b.text : ''))
              .filter(Boolean)
              .join('\n')
          : '';
    const cleaned = raw.trim();
    if (!cleaned) continue;
    lines.push(`${role}: ${cleaned.slice(0, 900)}`);
  }
  if (lines.length === 0) return prompt;
  let block = lines.join('\n\n');
  if (block.length > maxChars) {
    block = block.slice(block.length - maxChars);
  }
  return `Recent conversation context from this Taksal session:\n${block}\n\n---\nCurrent user request:\n${prompt}`;
}

export interface PooledAcpEntry {
  readonly key: string;
  readonly sessionId: string;
  readonly runtime: AcpAgentRuntime;
  turnsCompleted: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

const ACP_POOL_IDLE_MS = 15 * 60 * 1000;
export const acpRuntimePool = new Map<string, PooledAcpEntry>();

export function evictPooledEntry(key: string): Promise<void> {
  const entry = acpRuntimePool.get(key);
  if (!entry) return Promise.resolve();
  acpRuntimePool.delete(key);
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  return Promise.resolve(entry.runtime.close?.()).catch(() => undefined);
}

export function touchPooledEntry(entry: PooledAcpEntry): void {
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  const timer = setTimeout(() => {
    void evictPooledEntry(entry.key);
  }, ACP_POOL_IDLE_MS);
  timer.unref?.();
  entry.idleTimer = timer;
}

/** Close and evict any live pooled ACP runtime(s) for a session (called on switchModel / stopSession / archiveSession). */
export async function closePooledAcpRuntime(sessionId?: string | number | null): Promise<void> {
  const needle = sessionId == null ? null : String(sessionId);
  const targets: string[] = [];
  for (const [key, entry] of acpRuntimePool.entries()) {
    if (needle == null || entry.sessionId === needle) {
      targets.push(key);
    }
  }
  await Promise.all(targets.map((key) => evictPooledEntry(key)));
}

/** Return the number of currently active pooled ACP runtimes (diagnostics & tests). */
export function getPooledAcpRuntimeCount(): number {
  return acpRuntimePool.size;
}
