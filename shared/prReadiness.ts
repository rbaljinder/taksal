// This module also runs in the cockpit. Keep it free of Node dependencies.
interface PullRequest {
  state: string;
  ci_status: string;
  review_decision: string;
  unresolved_comments: number | null;
  checks_json: string | null;
}

export function checkedHead(pr: PullRequest): string {
  try {
    const sha = JSON.parse(pr.checks_json || '[]')[0]?.headOid;
    return typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha) ? sha : '';
  } catch { return ''; }
}

export function mergeBlocker(pr: PullRequest, verify?: string | null): string {
  if (pr.state !== 'open') return 'PR is not open for merge';
  if (pr.unresolved_comments) return `Review ${pr.unresolved_comments} open thread${pr.unresolved_comments === 1 ? '' : 's'}`;
  if (pr.ci_status !== 'passing') return 'Check CI status';
  if (pr.review_decision !== 'approved') return 'Approval required';
  if (verify && verify !== 'passed') return 'Verification required';
  if (pr.unresolved_comments !== 0 || !checkedHead(pr)) return 'Sync to verify head';
  return '';
}

interface LiveState {
  state?: string;
  isDraft?: boolean;
  headRefOid?: string;
  baseRefName?: string;
  reviewDecision?: string;
  commits?: { nodes?: { commit?: { statusCheckRollup?: { state?: string } } }[] };
  reviewThreads?: { nodes?: { isResolved?: boolean }[]; pageInfo?: { hasNextPage?: boolean } };
}

export function liveBlocker(pr: LiveState | undefined, expectedHead: string, base: string): string {
  if (!pr || pr.state !== 'OPEN' || pr.isDraft !== false) return 'Cannot verify an open, non-draft PR.';
  if (!expectedHead || pr.headRefOid !== expectedHead || pr.baseRefName !== base) return 'Head or base changed. Sync and review again.';
  if (pr.reviewDecision !== 'APPROVED') return 'Approval required.';
  if (pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state !== 'SUCCESS') return 'Checks are incomplete or failing.';
  const threads = pr.reviewThreads;
  if (threads?.pageInfo?.hasNextPage !== false || !threads.nodes?.every(t => t.isResolved === true)) {
    return 'Unresolved or unverified review threads.';
  }
  return '';
}
