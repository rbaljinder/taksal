/**
 * Taksal Self-MCP Control Plane (`server/selfMcp.ts`).
 *
 * Bridges Taksal's own coding agents (and the `taksal mcp` stdio bridge) to
 * Mistri's native Streamable HTTP MCP endpoint (`/api/apps/taksal/v1/$mcp`)
 * so you can inspect and orchestrate Taksal from inside Taksal safely:
 *
 * - Strict loopback-only URL validation (prevents SSRF).
 * - Friendly tool aliasing (`list_github_pr`, `run_spawnSubagent`, etc.) mapped
 *   automatically onto Mistri's hashed MCP wire tool names.
 * - Hard safety guardrails:
 *   - NEVER allows an agent to call `approveRequest` or `denyRequest` (no self-approval).
 *   - NEVER allows an agent to call `sendPrompt` against its own `sessionId` (no infinite recursion).
 *   - Separates read-only MCP queries (`taksal_mcp_read`) from mutating MCP control commands
 *     (`taksal_mcp_run`, gated by Taksal's `beforeTool` approval checkpoints).
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AcpMcpServerSpec } from '@mistriwork/acp';
import { redactSecrets } from './agent.ts';

export interface TaksalMcpToolSummary {
  readonly name: string;
  readonly wireName: string;
  readonly description: string;
  readonly readOnly: boolean;
  readonly inputKeys: readonly string[];
}

interface RawMcpTool {
  readonly name: string;
  readonly description?: string;
  readonly annotations?: { readonly readOnlyHint?: boolean };
  readonly inputSchema?: { readonly properties?: Record<string, unknown> };
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const FORBIDDEN_SELF_MCP_COMMANDS = new Set([
  'approverequest',
  'run_approverequest',
  'denyrequest',
  'run_denyrequest',
]);

/** Strip Mistri's trailing `_<24-hex>` suffix from an MCP tool name to produce a stable alias. */
export function normalizeMcpToolAlias(wireName: string): string {
  return wireName.replace(/_[a-f0-9]{20,}$/i, '');
}

/** Resolve and validate Taksal's local loopback Streamable HTTP MCP URL. */
export function resolveTaksalMcpUrl(overrideBaseUrl?: string): string {
  const rawBase =
    overrideBaseUrl?.trim() ||
    process.env.TAKSAL_URL?.trim() ||
    `http://127.0.0.1:${process.env.PORT?.trim() || '4111'}`;
  const cleaned = rawBase.replace(/\/+$/, '');
  const full = cleaned.endsWith('/$mcp') ? cleaned : `${cleaned}/api/apps/taksal/v1/$mcp`;
  const parsed = new URL(full);
  if (!['http:', 'https:'].includes(parsed.protocol) || !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Taksal Self-MCP only allows loopback endpoints, refused "${parsed.origin}".`);
  }
  return parsed.toString();
}

/** Validate safety guardrails before an agent invokes a Taksal MCP tool on itself. */
export function validateSelfMcpCall(opts: {
  readonly alias: string;
  readonly readOnly: boolean;
  readonly requireReadOnly: boolean;
  readonly args?: Record<string, unknown>;
  readonly callerSessionId?: number | string | null;
}): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const lower = opts.alias.toLowerCase();
  if (FORBIDDEN_SELF_MCP_COMMANDS.has(lower) || lower.includes('approverequest') || lower.includes('denyrequest')) {
    return {
      ok: false,
      reason: `Refused "${opts.alias}": coding agents are strictly forbidden from self-approving or denying operator approval requests.`,
    };
  }
  if (opts.requireReadOnly && !opts.readOnly) {
    return {
      ok: false,
      reason: `Refused "${opts.alias}" in read-only MCP query mode. Use taksal_mcp_run for mutating Taksal control commands.`,
    };
  }
  if ((lower === 'run_sendprompt' || lower === 'sendprompt') && opts.callerSessionId != null) {
    const keyObj = (opts.args?.key as Record<string, unknown> | undefined) ?? opts.args;
    const targetId = keyObj?.id ?? keyObj?.session_id;
    if (targetId != null && String(targetId) === String(opts.callerSessionId)) {
      return {
        ok: false,
        reason: `Refused recursive sendPrompt against caller session #${opts.callerSessionId}. Spawn a sub-agent or target a different session instead.`,
      };
    }
  }
  return { ok: true };
}

async function postMcpRpc<T>(
  mcpUrl: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const origin = new URL(mcpUrl).origin;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        origin,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params,
      }),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Taksal MCP HTTP ${res.status}: ${redactSecrets(text).slice(0, 240)}`);
    }
    // Support both application/json and SSE `data: {...}` responses.
    const jsonText = text.trim().startsWith('data:')
      ? text
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .filter(Boolean)
          .pop() ?? '{}'
      : text;
    const parsed = JSON.parse(jsonText) as { result?: T; error?: { code?: number; message?: string } };
    if (parsed.error) {
      throw new Error(`Taksal MCP error (${parsed.error.code ?? -1}): ${parsed.error.message ?? 'unknown error'}`);
    }
    if (parsed.result === undefined) {
      throw new Error('Taksal MCP returned an empty result.');
    }
    return parsed.result;
  } finally {
    clearTimeout(timer);
  }
}

/** List tools exposed by Taksal's own Streamable HTTP MCP server (optionally filtered by keyword). */
export async function listTaksalMcpTools(opts?: {
  readonly baseUrl?: string;
  readonly filter?: string;
  readonly onlyReadOnly?: boolean;
  readonly limit?: number;
}): Promise<{ readonly mcpUrl: string; readonly total: number; readonly tools: readonly TaksalMcpToolSummary[] }> {
  const mcpUrl = resolveTaksalMcpUrl(opts?.baseUrl);
  const res = await postMcpRpc<{ tools?: RawMcpTool[] }>(mcpUrl, 'tools/list', {});
  const rawTools = Array.isArray(res.tools) ? res.tools : [];

  const all: TaksalMcpToolSummary[] = rawTools.map((t) => {
    const alias = normalizeMcpToolAlias(t.name);
    const readOnly = Boolean(t.annotations?.readOnlyHint) || /^(list|get)_/i.test(alias);
    const inputKeys = Object.keys(t.inputSchema?.properties ?? {});
    return {
      name: alias,
      wireName: t.name,
      description: String(t.description ?? '').slice(0, 180),
      readOnly,
      inputKeys,
    };
  });

  const q = opts?.filter?.trim().toLowerCase() ?? '';
  const filtered = all.filter((t) => {
    if (FORBIDDEN_SELF_MCP_COMMANDS.has(t.name.toLowerCase())) return false;
    if (opts?.onlyReadOnly && !t.readOnly) return false;
    if (!q) return true;
    return t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
  });

  const limit = Math.min(80, Math.max(1, opts?.limit ?? 40));
  return {
    mcpUrl,
    total: filtered.length,
    tools: filtered.slice(0, limit),
  };
}

/** Resolve a friendly alias (`list_github_pr`, `spawnSubagent`, `run_spawnSubagent`) or wire name to a live MCP tool. */
export async function callTaksalMcpTool(opts: {
  readonly tool: string;
  readonly args?: Record<string, unknown>;
  readonly requireReadOnly: boolean;
  readonly callerSessionId?: number | string | null;
  readonly baseUrl?: string;
}): Promise<{ readonly ok: boolean; readonly tool: string; readonly wireName: string; readonly output: string }> {
  const catalog = await listTaksalMcpTools({ baseUrl: opts.baseUrl, limit: 500 });
  const wanted = opts.tool.trim();
  const wantedLower = wanted.toLowerCase();

  const match =
    catalog.tools.find((t) => t.wireName === wanted || t.name.toLowerCase() === wantedLower) ??
    catalog.tools.find((t) => t.name.toLowerCase() === `run_${wantedLower}`);

  // Run guardrails even before checking catalog match so forbidden tools always get a crisp denial.
  const preGuard = validateSelfMcpCall({
    alias: match?.name ?? wanted,
    readOnly: match?.readOnly ?? /^(list|get)_/i.test(wanted),
    requireReadOnly: opts.requireReadOnly,
    args: opts.args,
    callerSessionId: opts.callerSessionId,
  });
  if (!preGuard.ok) {
    throw new Error(preGuard.reason);
  }
  if (!match) {
    throw new Error(
      `Taksal MCP tool "${wanted}" was not found. Call taksal_mcp_list first to inspect available tools.`,
    );
  }

  const rpcResult = await postMcpRpc<{
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  }>(catalog.mcpUrl, 'tools/call', {
    name: match.wireName,
    arguments: opts.args ?? {},
  });

  const textParts = Array.isArray(rpcResult.content)
    ? rpcResult.content
        .map((c) => (typeof c.text === 'string' ? c.text : JSON.stringify(c)))
        .join('\n')
    : '';
  const rawOutput = textParts || JSON.stringify(rpcResult.structuredContent ?? rpcResult);
  const safeOutput = redactSecrets(rawOutput).slice(0, 6000);

  return {
    ok: !rpcResult.isError,
    tool: match.name,
    wireName: match.wireName,
    output: safeOutput,
  };
}

/** Build standard `.mcp.json` configuration snippets for both Streamable HTTP and stdio (`npx taksal mcp`). */
export function buildTaksalMcpClientConfig(baseOrigin = 'http://127.0.0.1:4111'): {
  readonly httpUrl: string;
  readonly stdioCommand: string;
  readonly mcpJson: string;
} {
  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  const httpUrl = `${cleanOrigin}/api/apps/taksal/v1/$mcp`;
  const config = {
    mcpServers: {
      taksal: {
        type: 'http',
        url: httpUrl,
      },
      'taksal-stdio': {
        command: 'npx',
        args: ['taksal', 'mcp', '--url', cleanOrigin],
      },
    },
  };
  return {
    httpUrl,
    stdioCommand: `npx taksal mcp --url ${cleanOrigin}`,
    mcpJson: JSON.stringify(config, null, 2),
  };
}

/**
 * Build loopback-only ACP v1 `mcpServers` + `extraEnv` for external coding CLI workers
 * (`claudeCodeAcp`, `codexAcp`, `geminiAcp`) so they automatically discover Taksal Self-MCP.
 */
export function buildAcpSelfMcpConfig(opts?: {
  readonly baseUrl?: string;
  readonly sessionId?: number | string | null;
}): {
  readonly mcpUrl: string;
  readonly mcpServers: readonly AcpMcpServerSpec[];
  readonly extraEnv: Readonly<Record<string, string>>;
} {
  const mcpUrl = resolveTaksalMcpUrl(opts?.baseUrl);
  const origin = new URL(mcpUrl).origin;
  const taksalBin = resolve(fileURLToPath(new URL('../bin/taksal.mjs', import.meta.url)));
  const envPairs: Array<{ readonly name: string; readonly value: string }> = [
    { name: 'TAKSAL_URL', value: origin },
    { name: 'TAKSAL_MCP_URL', value: mcpUrl },
  ];
  const extraEnv: Record<string, string> = {
    TAKSAL_URL: origin,
    TAKSAL_MCP_URL: mcpUrl,
  };
  if (opts?.sessionId != null) {
    const sid = String(opts.sessionId);
    envPairs.push({ name: 'TAKSAL_SESSION_ID', value: sid });
    extraEnv.TAKSAL_SESSION_ID = sid;
  }

  const mcpServers: readonly AcpMcpServerSpec[] = [
    {
      type: 'http',
      name: 'taksal',
      url: mcpUrl,
      headers: [],
    },
    {
      name: 'taksal-stdio',
      command: process.execPath,
      args: [taksalBin, 'mcp', '--url', origin],
      env: envPairs,
    },
  ];

  return { mcpUrl, mcpServers, extraEnv };
}

/**
 * Safely write or merge Taksal's MCP server entries into `<repoPath>/.mcp.json`
 * while preserving any existing unrelated `mcpServers` configured in the repository.
 */
export async function writeTaksalMcpJsonToRepo(opts: {
  readonly repoPath: string;
  readonly baseUrl?: string;
}): Promise<{
  readonly path: string;
  readonly created: boolean;
  readonly serverCount: number;
  readonly httpUrl: string;
}> {
  const mcpUrl = resolveTaksalMcpUrl(opts.baseUrl);
  const origin = new URL(mcpUrl).origin;
  const targetPath = join(resolve(opts.repoPath), '.mcp.json');

  let existing: Record<string, unknown> = {};
  let created = true;
  if (existsSync(targetPath)) {
    created = false;
    try {
      const raw = await readFile(targetPath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>;
      }
    } catch {
      existing = {};
    }
  }

  const prevServers =
    existing.mcpServers && typeof existing.mcpServers === 'object' && !Array.isArray(existing.mcpServers)
      ? (existing.mcpServers as Record<string, unknown>)
      : {};

  const mergedServers: Record<string, unknown> = {
    ...prevServers,
    taksal: {
      type: 'http',
      url: mcpUrl,
    },
    'taksal-stdio': {
      command: 'npx',
      args: ['taksal', 'mcp', '--url', origin],
    },
  };

  const nextDoc = {
    ...existing,
    mcpServers: mergedServers,
  };

  await writeFile(targetPath, `${JSON.stringify(nextDoc, null, 2)}\n`, 'utf8');

  return {
    path: targetPath,
    created,
    serverCount: Object.keys(mergedServers).length,
    httpUrl: mcpUrl,
  };
}
