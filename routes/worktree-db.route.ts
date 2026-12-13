/**
 * Worktree Database & Data Explorer Route (`routes/worktree-db.route.ts`).
 *
 * Wave 77: Mounted by Mistri at `POST /taksal/worktree-db`.
 * Supports read-only discovery (`discover`), schema inspection (`inspect`),
 * and capped read-only SQL querying (`query`) strictly contained inside the workspace worktree.
 */
import { defineRoute } from '@mistriwork/mistri/commands';
import {
  discoverWorktreeDatabases,
  inspectWorktreeSqliteDb,
  queryWorktreeSqliteDb,
} from '../server/worktreeDbExplorer.ts';

interface WorktreeDbPayload {
  readonly action?: 'discover' | 'inspect' | 'query';
  readonly workspaceId?: number;
  readonly dbPath?: string;
  readonly sql?: string;
  readonly maxRows?: number;
}

export default defineRoute({
  methods: ['POST'],
  auth: { roles: ['operator', 'owner', 'admin'] },
  reads: ['workspace', 'repository'],
  timeout: 15_000,
  async handle(ctx) {
    let body: WorktreeDbPayload;
    try {
      body = (await ctx.req.json()) as WorktreeDbPayload;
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

    const repo = ws.repository_id ? await ctx.db.repository.get(ws.repository_id) : null;
    const worktreeRoot = ws.worktree_path || repo?.local_path || process.cwd();
    const action = body.action ?? 'discover';

    if (action === 'discover') {
      const databases = discoverWorktreeDatabases(worktreeRoot);
      return ctx.json({
        ok: true,
        workspaceId,
        worktreeRootLabel: ws.branch || ws.name,
        databases,
      });
    }

    const dbPath = String(body.dbPath ?? '').trim();
    if (!dbPath) {
      return ctx.json({ ok: false, error: 'Missing dbPath' }, 400);
    }

    if (action === 'inspect') {
      const result = inspectWorktreeSqliteDb(worktreeRoot, dbPath);
      return ctx.json(result, result.ok ? 200 : 400);
    }

    if (action === 'query') {
      const sql = String(body.sql ?? '');
      const result = queryWorktreeSqliteDb(worktreeRoot, dbPath, sql, body.maxRows ?? 100);
      return ctx.json(result, result.ok ? 200 : 400);
    }

    return ctx.json({ ok: false, error: `Unsupported action: ${String(action)}` }, 400);
  },
});
