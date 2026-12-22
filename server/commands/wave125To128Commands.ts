/**
 * Waves 125–128 Modular Commands (`server/commands/wave125To128Commands.ts`):
 * - `recordTurnFeedbackCmd` (Wave 125): Persist thumbs-up / thumbs-down ratings for assistant
 *   turns to `.taksal/turn-feedback.json` and return live per-model quality stats.
 * - `applyPrSuggestionCmd` (Wave 128B): Apply a GitHub PR ```suggestion block directly to the
 *   target worktree file with strict path/symlink containment and live diff watch notification.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import {
  bool,
  defineCommand,
  field,
  int,
  refuse,
  shape,
  text,
} from '@mistriwork/mistri/commands';
import { summarizeTurnFeedback } from '../../shared/agentCitations.ts';
import { applyLineSuggestionToContent } from '../../shared/prSuggestions.ts';
import { loadTurnFeedback, recordTurnFeedback } from '../turnFeedback.ts';
import { notifyWorktreeChanged } from '../worktreeWatcher.ts';
import { home } from './shared.ts';

function assertContainedWorktreeFile(worktreeRoot: string, relPath: string): string {
  const cleaned = relPath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('\0') || isAbsolute(relPath)) {
    refuse('file_path must be a relative path inside the workspace worktree.');
  }
  const realRoot = existsSync(worktreeRoot) ? realpathSync(worktreeRoot) : resolve(worktreeRoot);
  const candidate = resolve(realRoot, cleaned);
  const rel = relative(realRoot, candidate);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    refuse('file_path escapes the active worktree directory.');
  }
  if (!existsSync(candidate)) {
    refuse(`File not found in worktree: ${cleaned}`);
  }
  const realCandidate = realpathSync(candidate);
  const realRel = relative(realRoot, realCandidate);
  if (!realRel || realRel.startsWith('..') || isAbsolute(realRel)) {
    refuse('Symlink escape blocked outside the active worktree directory.');
  }
  return realCandidate;
}

export const recordTurnFeedbackCmd = defineCommand({
  source: home,
  target: 'session',
  read: ['session', 'workspace', 'repository'],
  write: [],
  input: {
    action: field.choice(['record', 'list'] as const, { optional: true }),
    message_id: field.text({ max: 120, optional: true }),
    rating: field.choice(['up', 'down'] as const, { optional: true }),
    model: field.text({ max: 160, optional: true }),
    note: field.text({ max: 400, optional: true }),
  },
  output: shape({
    ok: bool(),
    summary_json: text({ max: 16_000 }),
    entries_json: text({ max: 24_000 }),
    total: int(),
    approval_rate_pct: int(),
    message: text({ max: 320 }),
  }),
  async prepare({ record, sources }, input) {
    const wsId = typeof record.workspace_id === 'number' ? record.workspace_id : Number(record.workspace_id);
    const ws = Number.isFinite(wsId) ? await sources.taksal.workspace.get(wsId) : null;
    const repoId = ws && ws.repository_id != null ? Number(ws.repository_id) : NaN;
    const repo = Number.isFinite(repoId) ? await sources.taksal.repository.get(repoId) : null;
    const repoRoot = String(repo?.local_path || ws?.worktree_path || process.cwd());

    const action = input.action ?? 'record';
    if (action === 'list') {
      const entries = loadTurnFeedback(repoRoot);
      const summary = summarizeTurnFeedback(entries);
      return {
        ok: true,
        summary_json: JSON.stringify(summary),
        entries_json: JSON.stringify(entries.slice(-80)),
        total: summary.total,
        approval_rate_pct: summary.approvalRatePct,
        message: `Loaded ${summary.total} turn rating(s).`,
      };
    }

    const msgId = (input.message_id ?? '').trim();
    if (!msgId) refuse('message_id is required to record turn feedback.');
    const rating = input.rating === 'down' ? 'down' : 'up';
    const { entries, summary } = recordTurnFeedback(repoRoot, {
      sessionId: Number(record.id),
      messageId: msgId,
      rating,
      model: input.model || (typeof record.model_override === 'string' ? record.model_override : undefined),
      note: input.note,
    });

    return {
      ok: true,
      summary_json: JSON.stringify(summary),
      entries_json: JSON.stringify(entries.slice(-80)),
      total: summary.total,
      approval_rate_pct: summary.approvalRatePct,
      message: `Saved ${rating === 'up' ? 'thumbs up' : 'thumbs down'} feedback (${summary.approvalRatePct}% positive across ${summary.total} rated turn(s)).`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});

export const applyPrSuggestionCmd = defineCommand({
  source: home,
  target: 'workspace',
  read: ['workspace'],
  write: [],
  input: {
    file_path: field.text({ min: 1, max: 400 }),
    start_line: field.int({ min: 1, max: 200_000 }),
    end_line: field.int({ min: 1, max: 200_000, optional: true }),
    replacement: field.text({ max: 64_000 }),
  },
  output: shape({
    ok: bool(),
    file_path: text({ max: 400 }),
    preview_diff: text({ max: 16_000 }),
    message: text({ max: 320 }),
  }),
  async prepare({ record }, input) {
    const worktreeRoot = String(record.worktree_path || '');
    if (!worktreeRoot || !existsSync(worktreeRoot)) {
      refuse('Active workspace worktree directory does not exist on disk.');
    }
    const targetFile = assertContainedWorktreeFile(worktreeRoot, input.file_path);
    const original = readFileSync(targetFile, 'utf8');
    const endLine = input.end_line && input.end_line >= input.start_line ? input.end_line : input.start_line;
    const applied = applyLineSuggestionToContent(original, input.start_line, endLine, input.replacement);
    if (!applied.ok) {
      refuse(applied.error || 'Could not apply suggestion at requested line range.');
    }
    writeFileSync(targetFile, applied.nextContent, 'utf8');
    notifyWorktreeChanged(worktreeRoot, input.file_path);
    return {
      ok: true,
      file_path: input.file_path,
      preview_diff: applied.previewDiff.slice(0, 15_500),
      message: `Applied PR suggestion to ${input.file_path}:${input.start_line}${endLine > input.start_line ? `-${endLine}` : ''}.`,
    };
  },
  async handle({ prepared }) {
    return prepared;
  },
});
