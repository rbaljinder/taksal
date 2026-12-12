/**
 * Living Shared Spec & Cross-Agent Contract Store (`server/livingSpec.ts`).
 *
 * Wave 65.1:
 * - Persists a structured shared engineering spec in `.taksal/spec-state.json` and
 *   automatically renders a clean, human-editable Markdown twin at `.taksal/spec.md`.
 * - Parallel agents across Cluster Studio worktrees receive the active Goal, Contracts,
 *   and open Acceptance Checklist items in `beforeTurn`, and can check off completed items
 *   or append updated API/type contracts via the `update_living_spec` tool.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface LivingSpecCheckItem {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
  readonly owner?: string;
}

export interface LivingSpecDocument {
  readonly version: 1;
  readonly title: string;
  readonly goal: string;
  readonly contracts: readonly string[];
  readonly checklist: readonly LivingSpecCheckItem[];
  readonly updatedAt: string;
  readonly updatedBy: string;
}

function specPaths(repoRoot: string): { readonly dir: string; readonly jsonPath: string; readonly mdPath: string } {
  const root = resolve(repoRoot);
  const dir = resolve(root, '.taksal');
  const jsonPath = resolve(dir, 'spec-state.json');
  const mdPath = resolve(dir, 'spec.md');
  if (!jsonPath.startsWith(`${root}/`) || !mdPath.startsWith(`${root}/`)) {
    throw new Error('Living spec path escapes repository root.');
  }
  return { dir, jsonPath, mdPath };
}

/** Render a human-readable `.taksal/spec.md` twin from the structured spec state. */
export function renderLivingSpecMarkdown(spec: LivingSpecDocument): string {
  const lines: string[] = [
    `# ${spec.title || 'Living Shared Spec'}`,
    '',
    `> Updated ${spec.updatedAt} by ${spec.updatedBy}`,
    '',
    '## Goal',
    spec.goal || '_No goal set yet._',
    '',
    '## Shared Contracts & Interfaces',
  ];
  if (spec.contracts.length === 0) {
    lines.push('_No shared contracts recorded yet._');
  } else {
    for (const c of spec.contracts) lines.push(`- ${c}`);
  }
  lines.push('', '## Acceptance Checklist');
  if (spec.checklist.length === 0) {
    lines.push('_No checklist items yet._');
  } else {
    for (const item of spec.checklist) {
      lines.push(`- [${item.done ? 'x' : ' '}] ${item.text}${item.owner ? ` _(${item.owner})_` : ''}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function loadLivingSpec(repoRoot: string): {
  readonly exists: boolean;
  readonly spec: LivingSpecDocument;
} {
  const { jsonPath } = specPaths(repoRoot);
  if (existsSync(jsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(jsonPath, 'utf8')) as Partial<LivingSpecDocument>;
      if (parsed && typeof parsed === 'object') {
        return {
          exists: true,
          spec: {
            version: 1,
            title: String(parsed.title ?? 'Living Shared Spec'),
            goal: String(parsed.goal ?? ''),
            contracts: Array.isArray(parsed.contracts) ? parsed.contracts.map(String).slice(0, 40) : [],
            checklist: Array.isArray(parsed.checklist)
              ? parsed.checklist.slice(0, 60).map((it, idx) => ({
                  id: String((it as LivingSpecCheckItem).id || `chk-${idx + 1}`),
                  text: String((it as LivingSpecCheckItem).text || ''),
                  done: Boolean((it as LivingSpecCheckItem).done),
                  ...((it as LivingSpecCheckItem).owner ? { owner: String((it as LivingSpecCheckItem).owner) } : {}),
                }))
              : [],
            updatedAt: String(parsed.updatedAt ?? new Date().toISOString()),
            updatedBy: String(parsed.updatedBy ?? 'operator'),
          },
        };
      }
    } catch {
      // fall through to default empty spec
    }
  }
  return {
    exists: false,
    spec: {
      version: 1,
      title: 'Living Shared Spec',
      goal: '',
      contracts: [],
      checklist: [],
      updatedAt: new Date().toISOString(),
      updatedBy: 'operator',
    },
  };
}

export function saveLivingSpec(
  repoRoot: string,
  input: {
    readonly title?: string;
    readonly goal?: string;
    readonly contracts?: readonly string[];
    readonly checklist?: readonly LivingSpecCheckItem[];
    readonly updatedBy?: string;
  },
): { readonly spec: LivingSpecDocument; readonly markdown: string } {
  const { dir, jsonPath, mdPath } = specPaths(repoRoot);
  const current = loadLivingSpec(repoRoot).spec;
  const spec: LivingSpecDocument = {
    version: 1,
    title: (input.title ?? current.title).trim().slice(0, 140) || 'Living Shared Spec',
    goal: (input.goal ?? current.goal).trim().slice(0, 1600),
    contracts: (input.contracts ?? current.contracts)
      .map((c) => c.trim().slice(0, 280))
      .filter(Boolean)
      .slice(0, 40),
    checklist: (input.checklist ?? current.checklist)
      .filter((it) => it.text.trim().length > 0)
      .slice(0, 60)
      .map((it, idx) => ({
        id: it.id?.trim() || `chk-${idx + 1}`,
        text: it.text.trim().slice(0, 220),
        done: Boolean(it.done),
        ...(it.owner?.trim() ? { owner: it.owner.trim().slice(0, 64) } : {}),
      })),
    updatedAt: new Date().toISOString(),
    updatedBy: (input.updatedBy ?? 'operator').trim().slice(0, 64) || 'operator',
  };
  const markdown = renderLivingSpecMarkdown(spec);
  mkdirSync(dir, { recursive: true });
  writeFileSync(jsonPath, JSON.stringify(spec, null, 2), 'utf8');
  writeFileSync(mdPath, markdown, 'utf8');
  return { spec, markdown };
}

export function addLivingSpecChecklistItem(
  repoRoot: string,
  text: string,
  owner?: string,
): { readonly spec: LivingSpecDocument; readonly added: LivingSpecCheckItem } {
  const cur = loadLivingSpec(repoRoot).spec;
  const added: LivingSpecCheckItem = {
    id: `chk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    text: text.trim().slice(0, 220),
    done: false,
    ...(owner?.trim() ? { owner: owner.trim().slice(0, 64) } : {}),
  };
  const saved = saveLivingSpec(repoRoot, {
    checklist: [...cur.checklist, added],
    updatedBy: owner ?? 'operator',
  });
  return { spec: saved.spec, added };
}

export function toggleLivingSpecChecklistItem(
  repoRoot: string,
  itemId: string,
  doneOverride?: boolean,
  updatedBy?: string,
): { readonly spec: LivingSpecDocument; readonly found: boolean } {
  const cur = loadLivingSpec(repoRoot).spec;
  let found = false;
  const next = cur.checklist.map((item) => {
    if (item.id !== itemId) return item;
    found = true;
    return {
      ...item,
      done: typeof doneOverride === 'boolean' ? doneOverride : !item.done,
      ...(updatedBy?.trim() ? { owner: updatedBy.trim().slice(0, 64) } : item.owner ? { owner: item.owner } : {}),
    };
  });
  const saved = saveLivingSpec(repoRoot, { checklist: next, updatedBy: updatedBy ?? 'operator' });
  return { spec: saved.spec, found };
}

export function appendLivingSpecContract(
  repoRoot: string,
  contract: string,
  updatedBy?: string,
): { readonly spec: LivingSpecDocument } {
  const cur = loadLivingSpec(repoRoot).spec;
  const clean = contract.trim().slice(0, 280);
  if (!clean) return { spec: cur };
  const next = cur.contracts.includes(clean) ? cur.contracts : [...cur.contracts, clean];
  return { spec: saveLivingSpec(repoRoot, { contracts: next, updatedBy: updatedBy ?? 'operator' }).spec };
}

/** Compact prompt block injected into `server/agent.ts` `beforeTurn` when `.taksal/spec-state.json` exists. */
export function buildLivingSpecPromptBlock(repoRoot: string): string | null {
  const { exists, spec } = loadLivingSpec(repoRoot);
  if (!exists || (!spec.goal && spec.contracts.length === 0 && spec.checklist.length === 0)) {
    return null;
  }
  const doneCount = spec.checklist.filter((c) => c.done).length;
  const openItems = spec.checklist.filter((c) => !c.done).slice(0, 8);
  const parts: string[] = [
    `[LIVING SHARED SPEC — ${spec.title} (${doneCount}/${spec.checklist.length} done)]`,
  ];
  if (spec.goal) parts.push(`Goal: ${spec.goal.slice(0, 320)}`);
  if (spec.contracts.length > 0) {
    parts.push('Shared contracts:');
    for (const c of spec.contracts.slice(-6)) parts.push(`- ${c}`);
  }
  if (openItems.length > 0) {
    parts.push('Open acceptance items (use update_living_spec to check off completed items):');
    for (const it of openItems) parts.push(`- [${it.id}] ${it.text}`);
  }
  return parts.join('\n');
}
