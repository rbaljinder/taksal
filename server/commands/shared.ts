/**
 * Shared command source & small helpers (`server/commands/shared.ts`).
 */
import { defineSource } from '@mistriwork/mistri/commands';
import type { Rows } from '../../mistri-schema.d.ts';
import type { AgentTurnCheckpoint } from '../agent.ts';

export const home = defineSource<Rows>('taksal');

export function detectLanguage(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts')) return 'ts';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'js';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.sh')) return 'bash';
  return 'text';
}

export function slugifyBranch(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9/_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 72) || 'feat/workspace'
  );
}

export function isoNow(now: () => Date): string {
  return now().toISOString();
}

export interface PendingToolWire {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly risk: 'low' | 'medium' | 'high';
  readonly preview: string;
}

export function joinReasoning(items: readonly { readonly text: string }[] | undefined): string | null {
  return items?.map((r) => r.text).join('\n') || null;
}

export function joinStepTools(items: readonly { readonly tool: string }[] | undefined): string | null {
  return items?.map((s) => s.tool).join(', ') || null;
}

export function mapPendingToolCalls(
  items:
    | readonly {
        readonly id: string;
        readonly name: string;
        readonly summary: string;
        readonly risk?: 'low' | 'medium' | 'high';
        readonly input: Record<string, unknown>;
        readonly payload?: Record<string, unknown>;
      }[]
    | undefined,
): PendingToolWire[] {
  return (items ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    summary: p.summary,
    risk: p.risk ?? 'medium',
    preview: JSON.stringify(p.payload ?? { tool: p.name, input: p.input }),
  }));
}

export function parseCheckpoint(raw: string | null | undefined): AgentTurnCheckpoint | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AgentTurnCheckpoint;
    if (parsed && parsed.version === 1 && typeof parsed.agentId === 'string') {
      return parsed;
    }
  } catch {
    // Ignore malformed checkpoint strings.
  }
  return null;
}
