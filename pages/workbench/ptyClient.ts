function resolveAppRoute(path: string): string {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/taksal/')) {
    return `/taksal${path}`;
  }
  return path;
}

export async function postPtyInput(payload: {
  readonly action: 'input' | 'resize' | 'close' | 'list' | 'snapshot';
  readonly workspaceId: number;
  readonly tabId: string;
  readonly data?: string;
  readonly cols?: number;
  readonly rows?: number;
}): Promise<Record<string, unknown>> {
  const res = await fetch(resolveAppRoute('/pty-input'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json().catch(() => ({ ok: false }))) as Record<string, unknown>;
}
