/**
 * Wave 96: Closed-Loop Verification-Driven Self-Repair Engine (`server/autoRepairLoop.ts`).
 *
 * Orchestrates a bounded `Verify -> Diagnose -> Patch -> Re-verify` loop:
 * 1. Snapshots a safety checkpoint before any repair attempt begins.
 * 2. Runs the target test / verification check; exits early if already green.
 * 3. Enforces both `maxAttempts` (default 3) and `spendCapUsd` (default $0.50).
 * 4. Fuses failing test output + stacktrace locations + LSP diagnostics into a focused repair prompt.
 * 5. Automatically rolls back to the pre-repair safety checkpoint if the loop exhausts attempts red.
 */

export interface AutoRepairDiagnosticInput {
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly targetFile?: string;
  readonly failureExcerpt: string;
  readonly stackLocations?: readonly { readonly file: string; readonly line: number }[];
  readonly lspDiagnostics?: readonly { readonly file: string; readonly line: number; readonly message: string }[];
  readonly priorAttemptSummaries?: readonly string[];
}

export interface AutoRepairAttemptRecord {
  readonly attempt: number;
  readonly promptExcerpt: string;
  readonly patchSummary: string;
  readonly verifyPassed: boolean;
  readonly verifySummary: string;
  readonly spendUsd: number;
  readonly durationMs: number;
}

export interface AutoRepairReport {
  readonly status: 'already_green' | 'repaired' | 'rolled_back' | 'budget_capped' | 'failed';
  readonly safetyCheckpointId: string | null;
  readonly rolledBack: boolean;
  readonly attemptsUsed: number;
  readonly maxAttempts: number;
  readonly totalSpendUsd: number;
  readonly spendCapUsd: number;
  readonly attempts: readonly AutoRepairAttemptRecord[];
  readonly digest: string;
}

export function buildAutoRepairDiagnosticPrompt(input: AutoRepairDiagnosticInput): string {
  const lines: string[] = [
    `[Auto-Repair Loop — Attempt ${input.attempt}/${input.maxAttempts}]`,
    input.targetFile
      ? `Fix the failing test/verification in \`${input.targetFile}\` with a minimal, surgical patch.`
      : `Fix the failing test/verification suite with a minimal, surgical patch.`,
  ];

  if (input.stackLocations && input.stackLocations.length > 0) {
    lines.push(
      `Stacktrace hotspots: ${input.stackLocations
        .slice(0, 6)
        .map((s) => `${s.file}:${s.line}`)
        .join(', ')}`,
    );
  }

  if (input.lspDiagnostics && input.lspDiagnostics.length > 0) {
    lines.push('Active LSP diagnostics:');
    for (const d of input.lspDiagnostics.slice(0, 5)) {
      lines.push(`- ${d.file}:${d.line} — ${d.message}`);
    }
  }

  if (input.priorAttemptSummaries && input.priorAttemptSummaries.length > 0) {
    lines.push('Prior unsuccessful attempts (do not repeat the same approach):');
    for (const prev of input.priorAttemptSummaries) {
      lines.push(`- ${prev}`);
    }
  }

  lines.push('', 'Failure output:', '```', input.failureExcerpt.trim().slice(0, 1400), '```');
  return lines.join('\n');
}

export async function runBoundedAutoRepairLoop(options: {
  readonly maxAttempts?: number;
  readonly spendCapUsd?: number;
  readonly targetFile?: string;
  readonly autoRollbackOnFail?: boolean;
  readonly lspDiagnostics?: readonly { readonly file: string; readonly line: number; readonly message: string }[];
  readonly stackLocations?: readonly { readonly file: string; readonly line: number }[];
  readonly createSafetyCheckpoint?: () => Promise<string | null> | string | null;
  readonly rollbackToCheckpoint?: (checkpointId: string) => Promise<boolean> | boolean;
  readonly verify: () => Promise<{ readonly ok: boolean; readonly summary: string; readonly failureExcerpt?: string }>;
  readonly applyRepair: (
    attempt: number,
    prompt: string,
  ) => Promise<{ readonly summary: string; readonly spendUsd?: number }>;
}): Promise<AutoRepairReport> {
  const maxAttempts = Math.max(1, Math.min(5, Math.floor(options.maxAttempts ?? 3)));
  const spendCapUsd = Math.max(0.01, Number(options.spendCapUsd ?? 0.5));
  const autoRollback = options.autoRollbackOnFail !== false;

  // Step 1: initial verify
  let currentVerify = await options.verify();
  if (currentVerify.ok) {
    return {
      status: 'already_green',
      safetyCheckpointId: null,
      rolledBack: false,
      attemptsUsed: 0,
      maxAttempts,
      totalSpendUsd: 0,
      spendCapUsd,
      attempts: [],
      digest: `Verification already green: ${currentVerify.summary}`,
    };
  }

  // Step 2: safety checkpoint before touching any files
  const safetyCheckpointId = options.createSafetyCheckpoint
    ? await options.createSafetyCheckpoint()
    : null;

  const attempts: AutoRepairAttemptRecord[] = [];
  const priorSummaries: string[] = [];
  let totalSpendUsd = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (totalSpendUsd >= spendCapUsd) {
      let rolledBack = false;
      if (autoRollback && safetyCheckpointId && options.rollbackToCheckpoint) {
        rolledBack = Boolean(await options.rollbackToCheckpoint(safetyCheckpointId));
      }
      return {
        status: 'budget_capped',
        safetyCheckpointId,
        rolledBack,
        attemptsUsed: attempts.length,
        maxAttempts,
        totalSpendUsd: Number(totalSpendUsd.toFixed(6)),
        spendCapUsd,
        attempts,
        digest: `Stopped after ${attempts.length} attempt(s): spend $${totalSpendUsd.toFixed(3)} reached cap $${spendCapUsd.toFixed(2)}.${rolledBack ? ' Rolled back to safety checkpoint.' : ''}`,
      };
    }

    const started = Date.now();
    const prompt = buildAutoRepairDiagnosticPrompt({
      attempt,
      maxAttempts,
      targetFile: options.targetFile,
      failureExcerpt: currentVerify.failureExcerpt || currentVerify.summary,
      stackLocations: options.stackLocations,
      lspDiagnostics: options.lspDiagnostics,
      priorAttemptSummaries: priorSummaries,
    });

    const patchRes = await options.applyRepair(attempt, prompt);
    const spend = Math.max(0, Number(patchRes.spendUsd ?? 0));
    totalSpendUsd += spend;

    currentVerify = await options.verify();
    attempts.push({
      attempt,
      promptExcerpt: prompt.slice(0, 240),
      patchSummary: patchRes.summary,
      verifyPassed: currentVerify.ok,
      verifySummary: currentVerify.summary,
      spendUsd: Number(spend.toFixed(6)),
      durationMs: Math.max(1, Date.now() - started),
    });

    if (currentVerify.ok) {
      return {
        status: 'repaired',
        safetyCheckpointId,
        rolledBack: false,
        attemptsUsed: attempt,
        maxAttempts,
        totalSpendUsd: Number(totalSpendUsd.toFixed(6)),
        spendCapUsd,
        attempts,
        digest: `Auto-repaired in ${attempt}/${maxAttempts} attempt(s) ($${totalSpendUsd.toFixed(3)}): ${currentVerify.summary}`,
      };
    }

    priorSummaries.push(`Attempt ${attempt}: ${patchRes.summary} -> ${currentVerify.summary}`);
  }

  // Step 3: exhausted attempts red -> automatic safety rollback
  let rolledBack = false;
  if (autoRollback && safetyCheckpointId && options.rollbackToCheckpoint) {
    rolledBack = Boolean(await options.rollbackToCheckpoint(safetyCheckpointId));
  }

  return {
    status: rolledBack ? 'rolled_back' : 'failed',
    safetyCheckpointId,
    rolledBack,
    attemptsUsed: attempts.length,
    maxAttempts,
    totalSpendUsd: Number(totalSpendUsd.toFixed(6)),
    spendCapUsd,
    attempts,
    digest: rolledBack
      ? `Exhausted ${maxAttempts} auto-repair attempt(s) ($${totalSpendUsd.toFixed(3)}) and rolled back to checkpoint ${safetyCheckpointId}.`
      : `Exhausted ${maxAttempts} auto-repair attempt(s) ($${totalSpendUsd.toFixed(3)}): ${currentVerify.summary}`,
  };
}
