/**
 * Live External `.mcp.json` Server Probe & Tool Bridge (`server/mcpClient.ts`).
 *
 * Discovers workspace `.mcp.json` / `.taksal/mcp.json` external MCP servers (skipping Taksal's
 * own loopback self-MCP entries to prevent recursion), probes live health + tool catalogs via
 * `@mistriwork/acp`'s `createStdioMcpClient` (or Streamable HTTP JSON-RPC), and executes
 * external MCP tool calls with strict timeouts and zero-secret config reporting.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createStdioMcpClient } from '@mistriwork/acp';

export interface ExternalMcpServerConfig {
  readonly name: string;
  readonly transport: 'stdio' | 'http';
  readonly command?: string;
  readonly args?: readonly string[];
  readonly url?: string;
  readonly envKeys: readonly string[];
  readonly sourceFile: string;
}

export interface ExternalMcpToolDescriptor {
  readonly name: string;
  readonly description: string;
}

export interface ExternalMcpProbeResult {
  readonly name: string;
  readonly transport: 'stdio' | 'http';
  readonly status: 'connected' | 'unreachable';
  readonly latencyMs: number;
  readonly tools: readonly ExternalMcpToolDescriptor[];
  readonly sourceFile: string;
  readonly error?: string;
}

const SELF_MCP_NAMES = new Set(['taksal', 'taksal-stdio', 'taksal-http']);

/**
 * Parse `.mcp.json` and `.taksal/mcp.json` in a worktree for external MCP servers.
 * Strictly zero-secret: records only env var key names, never raw secret values.
 */
export function loadExternalMcpConfigs(worktreePath: string): ExternalMcpServerConfig[] {
  const root = resolve(worktreePath);
  const candidates = ['.mcp.json', join('.taksal', 'mcp.json')];
  const seen = new Set<string>();
  const configs: ExternalMcpServerConfig[] = [];

  for (const rel of candidates) {
    const full = join(root, rel);
    if (!existsSync(full)) continue;
    try {
      const parsed = JSON.parse(readFileSync(full, 'utf8')) as {
        mcpServers?: Record<string, Record<string, unknown>>;
      };
      const servers = parsed?.mcpServers;
      if (!servers || typeof servers !== 'object') continue;
      for (const [name, raw] of Object.entries(servers)) {
        const cleanName = name.trim();
        if (!cleanName || SELF_MCP_NAMES.has(cleanName.toLowerCase()) || seen.has(cleanName)) continue;
        if (!raw || typeof raw !== 'object') continue;
        const url = typeof raw.url === 'string' && raw.url.trim() ? raw.url.trim() : undefined;
        const command = typeof raw.command === 'string' && raw.command.trim() ? raw.command.trim() : undefined;
        if (!url && !command) continue;
        if (url && /\/api\/apps\/taksal\/v1\/\$mcp/i.test(url)) continue;

        const args = Array.isArray(raw.args)
          ? raw.args.filter((a): a is string => typeof a === 'string')
          : [];
        const envObj = raw.env && typeof raw.env === 'object' ? (raw.env as Record<string, unknown>) : {};
        const envKeys = Object.keys(envObj).filter((k) => /^[A-Z0-9_]{2,64}$/i.test(k));

        seen.add(cleanName);
        configs.push({
          name: cleanName,
          transport: url ? 'http' : 'stdio',
          ...(command ? { command, args } : {}),
          ...(url ? { url } : {}),
          envKeys,
          sourceFile: rel,
        });
      }
    } catch {
      // ignore malformed JSON files
    }
  }

  return configs;
}

function isAllowedMcpHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return true;
  } catch {
    return false;
  }
}

/** Probe a single external MCP server for connectivity and its live tool catalog. */
export async function probeExternalMcpServer(
  config: ExternalMcpServerConfig,
  cwd: string,
  timeoutMs = 4500,
): Promise<ExternalMcpProbeResult> {
  const started = Date.now();
  if (config.transport === 'stdio' && config.command) {
    const client = createStdioMcpClient({
      command: config.command,
      args: config.args ?? [],
      cwd,
      passThroughEnv: [...config.envKeys],
      timeoutMs,
      clientInfo: { name: 'taksal', version: '0.0.1' },
    });
    try {
      await client.connect();
      const listed = await client.listTools();
      const tools: ExternalMcpToolDescriptor[] = listed.slice(0, 60).map((t) => ({
        name: String(t.name),
        description: String(t.description ?? '').slice(0, 180),
      }));
      return {
        name: config.name,
        transport: 'stdio',
        status: 'connected',
        latencyMs: Date.now() - started,
        tools,
        sourceFile: config.sourceFile,
      };
    } catch (err) {
      return {
        name: config.name,
        transport: 'stdio',
        status: 'unreachable',
        latencyMs: Date.now() - started,
        tools: [],
        sourceFile: config.sourceFile,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 180),
      };
    } finally {
      await Promise.resolve(client.close?.()).catch(() => undefined);
    }
  }

  if (config.transport === 'http' && config.url && isAllowedMcpHttpUrl(config.url)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const initRes = await fetch(config.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'taksal', version: '0.0.1' },
          },
        }),
        signal: controller.signal,
      });
      if (!initRes.ok) {
        throw new Error(`HTTP ${initRes.status}`);
      }
      const sessionHeader = initRes.headers.get('mcp-session-id');
      const listRes = await fetch(config.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(sessionHeader ? { 'mcp-session-id': sessionHeader } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
        signal: controller.signal,
      });
      const json = (await listRes.json().catch(() => ({}))) as {
        result?: { tools?: Array<{ name?: string; description?: string }> };
      };
      const tools: ExternalMcpToolDescriptor[] = (json.result?.tools ?? []).slice(0, 60).map((t) => ({
        name: String(t.name ?? ''),
        description: String(t.description ?? '').slice(0, 180),
      })).filter((t) => Boolean(t.name));
      return {
        name: config.name,
        transport: 'http',
        status: 'connected',
        latencyMs: Date.now() - started,
        tools,
        sourceFile: config.sourceFile,
      };
    } catch (err) {
      return {
        name: config.name,
        transport: 'http',
        status: 'unreachable',
        latencyMs: Date.now() - started,
        tools: [],
        sourceFile: config.sourceFile,
        error: (err instanceof Error ? err.message : String(err)).slice(0, 180),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    name: config.name,
    transport: config.transport,
    status: 'unreachable',
    latencyMs: Date.now() - started,
    tools: [],
    sourceFile: config.sourceFile,
    error: 'Invalid or unsupported MCP server configuration.',
  };
}

/** Probe all discovered external `.mcp.json` servers for a worktree concurrently. */
export async function probeWorktreeMcpServers(
  worktreePath: string,
  timeoutMs = 4500,
): Promise<ExternalMcpProbeResult[]> {
  const configs = loadExternalMcpConfigs(worktreePath);
  if (configs.length === 0) return [];
  return Promise.all(configs.map((cfg) => probeExternalMcpServer(cfg, worktreePath, timeoutMs)));
}

/** Invoke a named tool on a configured external `.mcp.json` server with timeout & cleanup. */
export async function callExternalMcpTool(options: {
  readonly worktreePath: string;
  readonly serverName: string;
  readonly toolName: string;
  readonly args?: Record<string, unknown>;
  readonly timeoutMs?: number;
}): Promise<{ readonly ok: boolean; readonly output: string }> {
  const configs = loadExternalMcpConfigs(options.worktreePath);
  const target = configs.find((c) => c.name.toLowerCase() === options.serverName.trim().toLowerCase());
  if (!target) {
    return { ok: false, output: `External MCP server "${options.serverName}" is not configured in .mcp.json.` };
  }
  const timeoutMs = options.timeoutMs ?? 15_000;
  if (target.transport === 'stdio' && target.command) {
    const client = createStdioMcpClient({
      command: target.command,
      args: target.args ?? [],
      cwd: options.worktreePath,
      passThroughEnv: [...target.envKeys],
      timeoutMs,
      clientInfo: { name: 'taksal', version: '0.0.1' },
    });
    try {
      await client.connect();
      const res = await client.callTool(options.toolName, options.args ?? {});
      const text = JSON.stringify(res).slice(0, 6000);
      return { ok: !res.isError, output: text };
    } catch (err) {
      return { ok: false, output: (err instanceof Error ? err.message : String(err)).slice(0, 400) };
    } finally {
      await Promise.resolve(client.close?.()).catch(() => undefined);
    }
  }
  if (target.transport === 'http' && target.url && isAllowedMcpHttpUrl(target.url)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(target.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: options.toolName, arguments: options.args ?? {} },
        }),
        signal: controller.signal,
      });
      const txt = await res.text();
      return { ok: res.ok, output: txt.slice(0, 6000) };
    } catch (err) {
      return { ok: false, output: (err instanceof Error ? err.message : String(err)).slice(0, 400) };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, output: `Unsupported transport for MCP server "${target.name}".` };
}
