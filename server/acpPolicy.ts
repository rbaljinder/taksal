/**
 * Mistri 1.16.0 Hardened ACP Write-Permission Scoping & Requester-Separation Guards
 * (`server/acpPolicy.ts`).
 *
 * Wave 91:
 * - Per-session / per-file write permission scope keys (`session:<id>:file:<relPath>`)
 *   preventing cross-session or cross-file privilege carry-over.
 * - One-use exact-content SHA-256 write grants so approving one file patch never authorizes
 *   a mutated second write to the same file.
 * - Adapter-aware persistence filter: refuses to persist `allow_always` / `reject_always`
 *   choices that were not explicitly offered by the ACP adapter (Mistri 1.16.0 #288).
 * - Distinct-requester approval guard (Mistri 1.16.0 #280): blocks self-approval on
 *   high-risk commands when team/remote distinct-requester enforcement is enabled.
 */
import { createHash } from 'node:crypto';
import { createAcpClient } from '@mistriwork/acp/client';

export type AcpPermissionChoice = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';

export interface OneUseContentGrant {
  readonly scopeKey: string;
  readonly contentSha256: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  consumed: boolean;
}

export interface RequesterSeparationInput {
  readonly requestedBy?: string | null;
  readonly decidedBy?: string | null;
  readonly riskLevel?: string | null;
  readonly enforceDistinctRequester: boolean;
}

export interface RequesterSeparationDecision {
  readonly allowed: boolean;
  readonly reason?: string;
}

/** Normalize relative workspace paths into a stable, traversal-safe scope segment. */
export function normalizeScopedRelPath(relPath: string): string {
  const cleaned = String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .trim();
  const segments = cleaned.split('/').filter((seg) => seg && seg !== '.' && seg !== '..');
  return segments.join('/');
}

/** Deterministic per-session/per-file ACP write scope key. */
export function buildAcpWriteScopeKey(sessionId: number | string, relPath: string): string {
  const normPath = normalizeScopedRelPath(relPath);
  return `session:${String(sessionId).trim()}:file:${normPath || '<root>'}`;
}

/** Compute SHA-256 hex digest of UTF-8 file content for exact-content approval matching. */
export function hashFileContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/** Mint a one-use exact-content write grant scoped to a single session + relative file. */
export function createOneUseContentGrant(
  sessionId: number | string,
  relPath: string,
  content: string,
  ttlMs = 5 * 60_000,
): OneUseContentGrant {
  const now = Date.now();
  return {
    scopeKey: buildAcpWriteScopeKey(sessionId, relPath),
    contentSha256: hashFileContent(content),
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + Math.max(10_000, ttlMs)).toISOString(),
    consumed: false,
  };
}

/**
 * Verify and atomically consume a matching one-use exact-content write grant.
 * Returns `true` only if an unconsumed, unexpired grant matches both the exact
 * per-session/per-file scope key AND the exact SHA-256 content hash.
 */
export function verifyAndConsumeContentGrant(
  grants: readonly OneUseContentGrant[],
  sessionId: number | string,
  relPath: string,
  content: string,
  nowMs = Date.now(),
): boolean {
  const expectedScope = buildAcpWriteScopeKey(sessionId, relPath);
  const expectedHash = hashFileContent(content);
  for (const grant of grants) {
    if (grant.consumed) continue;
    if (grant.scopeKey !== expectedScope) continue;
    if (grant.contentSha256 !== expectedHash) continue;
    const exp = Date.parse(grant.expiresAt);
    if (Number.isFinite(exp) && exp < nowMs) continue;
    grant.consumed = true;
    return true;
  }
  return false;
}

/**
 * Mistri 1.16.0 (#288): Never persist `allow_always` or `reject_always` when the
 * ACP adapter did not explicitly offer that option in its permission request.
 */
export function filterPersistablePermissionChoice(
  choice: AcpPermissionChoice,
  offeredOptionIds: readonly string[],
): { readonly effectiveChoice: AcpPermissionChoice; readonly persist: boolean } {
  const offered = new Set(offeredOptionIds.map((id) => id.trim().toLowerCase()));
  if (choice === 'allow_always') {
    if (!offered.has('allow_always')) {
      return { effectiveChoice: 'allow_once', persist: false };
    }
    return { effectiveChoice: 'allow_always', persist: true };
  }
  if (choice === 'reject_always') {
    if (!offered.has('reject_always')) {
      return { effectiveChoice: 'reject_once', persist: false };
    }
    return { effectiveChoice: 'reject_always', persist: true };
  }
  return { effectiveChoice: choice, persist: false };
}

/**
 * Mistri 1.16.0 (#280): Distinct-requester approval guard for high-risk mutations.
 * On single-operator loopback mode (`enforceDistinctRequester: false`), all approvals pass;
 * when enabled for remote/team mode, high-risk actions require a different reviewer actor.
 */
export function evaluateRequesterSeparation(input: RequesterSeparationInput): RequesterSeparationDecision {
  if (!input.enforceDistinctRequester) {
    return { allowed: true };
  }
  const risk = String(input.riskLevel ?? '').toLowerCase();
  if (risk !== 'high') {
    return { allowed: true };
  }
  const req = String(input.requestedBy ?? '').trim().toLowerCase();
  const dec = String(input.decidedBy ?? '').trim().toLowerCase();
  if (req && dec && req === dec) {
    return {
      allowed: false,
      reason: `Distinct-requester guard: high-risk approval requested by "${input.requestedBy}" must be decided by a different reviewer.`,
    };
  }
  return { allowed: true };
}

/** Verify `@mistriwork/acp/client` subpath availability at runtime. */
export function isAcpClientSubpathAvailable(): boolean {
  return typeof createAcpClient === 'function';
}
