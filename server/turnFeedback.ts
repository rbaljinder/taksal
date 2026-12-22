/**
 * Turn Quality Feedback Persistence (`.taksal/turn-feedback.json`, `server/turnFeedback.ts`).
 *
 * Wave 125: Persists thumbs-up / thumbs-down ratings for assistant turns so Taksal's
 * Analytics & Model Routing scorecards reflect real developer signal.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  summarizeTurnFeedback,
  type TurnFeedbackRecord,
  type TurnFeedbackSummary,
} from '../shared/agentCitations.ts';

const MAX_FEEDBACK_ENTRIES = 400;

function feedbackFilePath(repoRoot: string): string {
  return join(resolve(repoRoot), '.taksal', 'turn-feedback.json');
}

export function loadTurnFeedback(repoRoot: string): readonly TurnFeedbackRecord[] {
  const file = feedbackFilePath(repoRoot);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r): r is TurnFeedbackRecord => Boolean(r && typeof r === 'object' && 'messageId' in r))
      .slice(-MAX_FEEDBACK_ENTRIES);
  } catch {
    return [];
  }
}

export function recordTurnFeedback(
  repoRoot: string,
  entry: Omit<TurnFeedbackRecord, 'updatedAt'> & { readonly updatedAt?: string },
): { readonly entries: readonly TurnFeedbackRecord[]; readonly summary: TurnFeedbackSummary } {
  const file = feedbackFilePath(repoRoot);
  const existing = loadTurnFeedback(repoRoot);
  const normalized: TurnFeedbackRecord = {
    sessionId: entry.sessionId,
    messageId: String(entry.messageId),
    rating: entry.rating === 'down' ? 'down' : 'up',
    model: entry.model?.trim() || undefined,
    note: entry.note?.trim().slice(0, 400) || undefined,
    updatedAt: entry.updatedAt || new Date().toISOString(),
  };

  const filtered = existing.filter(
    (item) => !(item.sessionId === normalized.sessionId && item.messageId === normalized.messageId),
  );
  const next = [...filtered, normalized].slice(-MAX_FEEDBACK_ENTRIES);

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf8');

  return {
    entries: next,
    summary: summarizeTurnFeedback(next),
  };
}
