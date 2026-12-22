/**
 * Inline `[n]` Knowledge & Code Citations + Turn Feedback Helpers (`shared/agentCitations.ts`).
 *
 * Wave 125 (Mistri 1.26.0):
 * - Aligns with `@mistriwork/agent-ui`'s `AgentCitation` shape (`id`, `label`, `href`, `source`, `excerpt`).
 * - Resolves `[1]`, `[2]` markers in assistant prose against `.taksal/knowledge/` search hits,
 *   Markdown reference links (`[1]: ...`), and verified file paths without ever using raw HTML.
 * - Aggregates thumbs-up / thumbs-down turn feedback for Analytics & routing scorecards.
 */

export interface ResolvedAgentCitation {
  readonly index: number;
  readonly id: string;
  readonly label: string;
  readonly source?: string;
  readonly href?: string;
  readonly excerpt?: string;
  readonly filePath?: string;
  readonly line?: number;
  readonly knowledgeDoc?: string;
}

export interface KnowledgeCitationSeed {
  readonly index?: number;
  readonly filename: string;
  readonly title?: string;
  readonly excerpt?: string;
  readonly snippet?: string;
}

export type CitationTextSegment =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'citation'; readonly index: number };

const REF_DEF_RE = /^\s*\[(\d{1,2})\]:\s*(\S+)(?:\s+[—–-]\s*(.+)|\s+"([^"]+)"|\s+(.+))?$/gm;
const INLINE_CITE_RE = /\[(\d{1,2})\](?!\()/g;
const FILE_LINE_RE = /^([A-Za-z0-9_@./-]+\.[A-Za-z0-9]{1,10})(?::(\d+))?$/;

/**
 * Split a plain text run into prose segments and valid `[n]` citation indices
 * (`1 <= n <= maxIndex`). Leaves non-matching bracketed numbers untouched.
 */
export function splitTextWithCitations(text: string, maxIndex: number): readonly CitationTextSegment[] {
  if (!text || maxIndex <= 0) return text ? [{ kind: 'text', value: text }] : [];
  const out: CitationTextSegment[] = [];
  let cursor = 0;
  INLINE_CITE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_CITE_RE.exec(text)) !== null) {
    const num = Number(match[1]);
    if (!Number.isInteger(num) || num < 1 || num > maxIndex) continue;
    if (match.index > cursor) {
      out.push({ kind: 'text', value: text.slice(cursor, match.index) });
    }
    out.push({ kind: 'citation', index: num });
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    out.push({ kind: 'text', value: text.slice(cursor) });
  }
  return out;
}

/**
 * Extract ordered, verifiable citations for an assistant message.
 * Combines explicit Markdown reference definitions (`[1]: target — excerpt`)
 * with active `.taksal/knowledge/` search citations when referenced inline via `[n]`.
 */
export function extractTurnCitations(
  content: string,
  knowledgeSeeds: readonly KnowledgeCitationSeed[] = [],
): readonly ResolvedAgentCitation[] {
  if (!content) return [];

  const referencedIndices = new Set<number>();
  INLINE_CITE_RE.lastIndex = 0;
  let inlineMatch: RegExpExecArray | null;
  while ((inlineMatch = INLINE_CITE_RE.exec(content)) !== null) {
    const idx = Number(inlineMatch[1]);
    if (Number.isInteger(idx) && idx >= 1 && idx <= 20) {
      referencedIndices.add(idx);
    }
  }

  const byIndex = new Map<number, ResolvedAgentCitation>();

  // 1. Parse explicit reference definitions `[n]: <url-or-file> — <excerpt>`
  REF_DEF_RE.lastIndex = 0;
  let defMatch: RegExpExecArray | null;
  while ((defMatch = REF_DEF_RE.exec(content)) !== null) {
    const idx = Number(defMatch[1]);
    const target = (defMatch[2] ?? '').trim();
    const note = (defMatch[3] ?? defMatch[4] ?? defMatch[5] ?? '').trim();
    if (!Number.isInteger(idx) || idx < 1 || idx > 20 || !target) continue;

    const isHttp = /^https?:\/\//i.test(target);
    const fileMatch = !isHttp ? FILE_LINE_RE.exec(target) : null;
    byIndex.set(idx, {
      index: idx,
      id: `cite-${idx}`,
      label: fileMatch ? target : note || target,
      source: isHttp ? target : fileMatch ? fileMatch[1] : target,
      href: isHttp ? target : undefined,
      excerpt: note || undefined,
      filePath: fileMatch ? fileMatch[1] : undefined,
      line: fileMatch?.[2] ? Number(fileMatch[2]) : undefined,
    });
  }

  // 2. Fill referenced indices from Knowledge Base seeds if not already defined
  if (knowledgeSeeds.length > 0 && referencedIndices.size > 0) {
    for (let i = 0; i < knowledgeSeeds.length; i++) {
      const seed = knowledgeSeeds[i]!;
      const idx = seed.index ?? i + 1;
      if (!referencedIndices.has(idx) || byIndex.has(idx)) continue;
      byIndex.set(idx, {
        index: idx,
        id: `kb-${idx}-${seed.filename}`,
        label: seed.title || seed.filename,
        source: `.taksal/knowledge/${seed.filename}`,
        excerpt: (seed.excerpt || seed.snippet || '').trim() || undefined,
        knowledgeDoc: seed.filename,
      });
    }
  }

  return Array.from(byIndex.values()).sort((a, b) => a.index - b.index);
}

export interface TurnFeedbackRecord {
  readonly sessionId: number;
  readonly messageId: string;
  readonly rating: 'up' | 'down';
  readonly model?: string;
  readonly note?: string;
  readonly updatedAt: string;
}

export interface TurnFeedbackModelStats {
  readonly model: string;
  readonly up: number;
  readonly down: number;
  readonly approvalRatePct: number;
}

export interface TurnFeedbackSummary {
  readonly total: number;
  readonly up: number;
  readonly down: number;
  readonly approvalRatePct: number;
  readonly byModel: readonly TurnFeedbackModelStats[];
}

export function summarizeTurnFeedback(records: readonly TurnFeedbackRecord[]): TurnFeedbackSummary {
  let up = 0;
  let down = 0;
  const modelMap = new Map<string, { up: number; down: number }>();

  for (const r of records) {
    const modelKey = (r.model || 'Unknown model').trim() || 'Unknown model';
    const entry = modelMap.get(modelKey) ?? { up: 0, down: 0 };
    if (r.rating === 'up') {
      up += 1;
      entry.up += 1;
    } else {
      down += 1;
      entry.down += 1;
    }
    modelMap.set(modelKey, entry);
  }

  const total = up + down;
  const byModel: TurnFeedbackModelStats[] = Array.from(modelMap.entries())
    .map(([model, counts]) => {
      const mTotal = counts.up + counts.down;
      return {
        model,
        up: counts.up,
        down: counts.down,
        approvalRatePct: mTotal > 0 ? Math.round((counts.up / mTotal) * 100) : 0,
      };
    })
    .sort((a, b) => b.up + b.down - (a.up + a.down));

  return {
    total,
    up,
    down,
    approvalRatePct: total > 0 ? Math.round((up / total) * 100) : 0,
    byModel,
  };
}
