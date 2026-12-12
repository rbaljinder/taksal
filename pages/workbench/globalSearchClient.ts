/**
 * Mistri 1.12.0 Live Cross-Resource Global Search Client (`pages/workbench/globalSearchClient.ts`).
 *
 * Queries Mistri 1.12.0's auto-mounted `GET /api/search?q=...&limit=...` endpoint with
 * `AbortController` cancellation so the workbench can jump directly to matching sessions,
 * worktrees, PRs, and diff comments with zero custom search infrastructure.
 */

export interface MistriGlobalSearchHit {
  readonly resource: string;
  readonly resourceLabel: string;
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly href?: string;
}

interface RawSearchGroup {
  readonly resource?: string;
  readonly label?: string;
  readonly items?: readonly {
    readonly id?: string | number;
    readonly key?: string | number;
    readonly title?: string;
    readonly label?: string;
    readonly subtitle?: string;
    readonly snippet?: string;
    readonly path?: string;
    readonly href?: string;
  }[];
}

interface RawSearchResponse {
  readonly groups?: readonly RawSearchGroup[];
}

export async function queryMistriGlobalSearch(
  query: string,
  options?: { readonly limit?: number; readonly signal?: AbortSignal },
): Promise<MistriGlobalSearchHit[]> {
  const q = query.trim();
  if (q.length < 2 || typeof fetch !== 'function') return [];
  const limit = Math.max(1, Math.min(24, options?.limit ?? 12));
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=${limit}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: options?.signal,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as RawSearchResponse;
    const out: MistriGlobalSearchHit[] = [];
    for (const group of json.groups ?? []) {
      const resource = String(group.resource ?? 'record');
      const resourceLabel = String(group.label ?? resource);
      for (const item of group.items ?? []) {
        const id = String(item.id ?? item.key ?? '');
        const title = String(item.title ?? item.label ?? id).trim();
        if (!id || !title) continue;
        out.push({
          resource,
          resourceLabel,
          id,
          title,
          subtitle: item.subtitle ?? item.snippet ?? undefined,
          href: item.href ?? item.path ?? undefined,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}
