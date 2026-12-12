/**
 * Interactive PTY Input, Resize & Tab Lifecycle Route (`routes/pty-input.route.ts`).
 *
 * Wave 58: Mounted by Mistri at `POST /taksal/pty-input`.
 * Handles low-latency keystroke delivery (`input`), `SIGWINCH` (`resize`),
 * tab enumeration (`list`), and tab teardown (`close`) for active worktree PTYs.
 */
import { defineRoute } from '@mistriwork/mistri/commands';
import {
  closePtySession,
  isPtyAvailable,
  listPtyTabs,
  resizePtySession,
  sanitizePtyTabId,
  writePtyInput,
} from '../server/ptyManager.ts';

interface PtyInputPayload {
  readonly action?: 'input' | 'resize' | 'close' | 'list';
  readonly workspaceId?: number;
  readonly tabId?: string;
  readonly data?: string;
  readonly cols?: number;
  readonly rows?: number;
}

export default defineRoute({
  methods: ['POST'],
  auth: { roles: ['operator', 'owner', 'admin'] },
  reads: ['workspace'],
  timeout: 10_000,
  async handle(ctx) {
    let body: PtyInputPayload;
    try {
      body = (await ctx.req.json()) as PtyInputPayload;
    } catch {
      return ctx.json({ ok: false, error: 'Invalid JSON payload' }, 400);
    }

    const workspaceId = Number(body.workspaceId);
    if (!Number.isInteger(workspaceId) || workspaceId <= 0) {
      return ctx.json({ ok: false, error: 'Invalid workspaceId' }, 400);
    }

    const ws = await ctx.db.workspace.get(workspaceId);
    if (!ws) {
      return ctx.notFound('Workspace not found');
    }

    const action = body.action ?? 'input';
    const tabId = sanitizePtyTabId(body.tabId);

    if (action === 'list') {
      return ctx.json({
        ok: true,
        ptyAvailable: isPtyAvailable(),
        tabs: listPtyTabs(workspaceId),
      });
    }

    if (action === 'resize') {
      const res = resizePtySession(workspaceId, tabId, Number(body.cols ?? 100), Number(body.rows ?? 24));
      return ctx.json({ ok: res.ok, cols: res.cols, rows: res.rows });
    }

    if (action === 'close') {
      const res = closePtySession(workspaceId, tabId);
      return ctx.json({ ok: true, closed: res.closed, tabs: listPtyTabs(workspaceId) });
    }

    if (typeof body.data !== 'string') {
      return ctx.json({ ok: false, error: 'Missing input data string' }, 400);
    }

    const res = writePtyInput(workspaceId, tabId, body.data);
    return ctx.json(res, res.ok ? 200 : 409);
  },
});
