// Git status --porcelain=v1 --branch -z. A rename has a second NUL-delimited
// path. A file with both index and worktree edits still counts only once.
export interface CheckoutStatus {
  branch: string;
  changed: number;
  staged: number;
  modified: number;
  untracked: number;
}

export function parseCheckoutStatus(raw: string): CheckoutStatus | null {
  const [header, ...records] = raw.split('\0');
  if (!header?.startsWith('## ')) return null;
  const branch = header.slice(3).split('...')[0]!.replace(/^(No commits yet on |Initial commit on )/, '');
  const result = { branch, changed: 0, staged: 0, modified: 0, untracked: 0 };
  for (let i = 0; i < records.length; i++) {
    const entry = records[i]!;
    if (!entry || entry.startsWith('!!')) continue;
    result.changed++;
    if (entry.startsWith('??')) result.untracked++;
    else {
      if (entry[0] !== ' ') result.staged++;
      if (entry[1] !== ' ') result.modified++;
      if (/[RC]/.test(entry.slice(0, 2))) i++;
    }
  }
  return result;
}
