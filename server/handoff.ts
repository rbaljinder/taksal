/**
 * Session Handoff & Portable Context Brief Builder (`server/handoff.ts`).
 *
 * Wave 44.1: Distills a long multi-turn session into a structured `.taksal-handoff.md`
 * brief (goal, key decisions, modified files, verification state, next steps) so a fresh
 * clean-context session can continue immediately on the exact same worktree without token bloat.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface HandoffMessageSample {
  readonly role: string;
  readonly content: string;
  readonly createdAt?: string | null;
}

export interface SessionHandoffInput {
  readonly sessionTitle: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly repoName: string;
  readonly messages: readonly HandoffMessageSample[];
  readonly changedFiles: readonly string[];
  readonly insertions: number;
  readonly deletions: number;
  readonly verifySummary?: string | null;
  readonly openCommentsCount?: number;
}

export interface SessionHandoffResult {
  readonly markdown: string;
  readonly filePath: string;
  readonly writtenToDisk: boolean;
  readonly distilledTurns: number;
}

function clipText(raw: string, max = 260): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Build a structured, portable Markdown handoff brief from a session's transcript & diff. */
export function buildSessionHandoffBrief(input: SessionHandoffInput): {
  readonly markdown: string;
  readonly distilledTurns: number;
} {
  const userMsgs = input.messages.filter((m) => m.role === 'user' || m.role === 'steer');
  const assistantMsgs = input.messages.filter((m) => m.role === 'assistant');

  const initialGoal = userMsgs[0]?.content ? clipText(userMsgs[0].content, 360) : input.sessionTitle;
  const recentDirectives = userMsgs.slice(-4).map((m) => `- ${clipText(m.content, 200)}`);
  const recentOutcomes = assistantMsgs.slice(-3).map((m) => `- ${clipText(m.content, 240)}`);

  const lines: string[] = [
    `# Session Handoff Brief — ${input.sessionTitle}`,
    '',
    `- **Repository:** \`${input.repoName}\``,
    `- **Branch:** \`${input.branch}\` → \`${input.baseBranch}\``,
    `- **Diff Footprint:** ${input.changedFiles.length} file(s) (\`+${input.insertions} / -${input.deletions}\`)`,
    `- **Prior Transcript:** ${input.messages.length} message(s) distilled into clean handoff context`,
    ...(input.verifySummary ? [`- **Latest Verification:** ${clipText(input.verifySummary, 180)}`] : []),
    ...(input.openCommentsCount ? [`- **Open Review Comments:** ${input.openCommentsCount}`] : []),
    '',
    '## Original Goal',
    initialGoal,
    '',
  ];

  if (input.changedFiles.length > 0) {
    lines.push('## Modified Files');
    for (const f of input.changedFiles.slice(0, 35)) {
      lines.push(`- \`${f}\``);
    }
    if (input.changedFiles.length > 35) {
      lines.push(`- _…and ${input.changedFiles.length - 35} more file(s)_`);
    }
    lines.push('');
  }

  if (recentDirectives.length > 0) {
    lines.push('## Recent User Directives', ...recentDirectives, '');
  }

  if (recentOutcomes.length > 0) {
    lines.push('## Latest Agent Progress & Decisions', ...recentOutcomes, '');
  }

  lines.push(
    '## Continuing Instructions',
    'Continue directly on this worktree from the state above. Inspect `git status` / `git diff` if needed before editing, keep prior decisions intact, and run repo checks before wrapping up.',
    '',
  );

  return {
    markdown: lines.join('\n'),
    distilledTurns: Math.max(userMsgs.length, assistantMsgs.length),
  };
}

/** Generate and write `.taksal-handoff.md` safely inside the isolated worktree root. */
export function writeSessionHandoffFile(
  worktreePath: string,
  input: SessionHandoffInput,
): SessionHandoffResult {
  const { markdown, distilledTurns } = buildSessionHandoffBrief(input);
  const root = resolve(worktreePath);
  const relPath = '.taksal-handoff.md';
  if (!existsSync(root)) {
    return { markdown, filePath: relPath, writtenToDisk: false, distilledTurns };
  }
  const abs = resolve(root, relPath);
  if (!abs.startsWith(`${root}/`)) {
    return { markdown, filePath: relPath, writtenToDisk: false, distilledTurns };
  }
  try {
    writeFileSync(abs, markdown, 'utf8');
    return { markdown, filePath: relPath, writtenToDisk: true, distilledTurns };
  } catch {
    return { markdown, filePath: relPath, writtenToDisk: false, distilledTurns };
  }
}
