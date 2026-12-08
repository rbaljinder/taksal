/**
 * Timing-Safe HMAC-Verified GitHub Webhook Endpoint (`routes/webhooks/github.route.ts`).
 *
 * Built on Mistri 1.7.0 `defineWebhook`:
 * - Verifies `X-Hub-Signature-256` against `process.env.TAKSAL_GITHUB_WEBHOOK_SECRET`
 *   using constant-time HMAC-SHA256 before executing any handler logic.
 * - Runs strictly under the least-privilege `webhook_github` service role (`service: true`).
 * - Immediately syncs watched GitHub PRs and dispatches matching `on_ci_fail` / `on_pr_comment` routines.
 */
import { defineWebhook } from '@mistriwork/mistri/commands';
import { classifyGithubWebhookEvent } from '../../server/github.ts';

export default defineWebhook({
  verify: {
    hmac: 'sha256',
    header: 'x-hub-signature-256',
    secret: 'TAKSAL_GITHUB_WEBHOOK_SECRET',
    prefix: 'sha256=',
  },
  role: 'webhook_github',
  reads: ['repository', 'routine'],
  commands: ['syncGithubCockpit', 'runRoutineNow'],
  timeout: 25_000,
  async handle(ctx) {
    const eventName = ctx.req.headers.get('x-github-event') ?? 'unknown';
    const payload = ctx.bodyJson<Record<string, unknown>>();
    const normalized = classifyGithubWebhookEvent(eventName, payload);

    if (normalized.action === 'ignore' || !normalized.repoSlug) {
      return ctx.json({ ok: true, action: normalized.action, summary: normalized.summary });
    }

    const repos = await ctx.db.repository.where({ slug: normalized.repoSlug });
    const repo = repos[0];
    if (!repo) {
      return ctx.json({ ok: true, action: 'unwatched_repo', repoSlug: normalized.repoSlug });
    }

    await ctx.run('syncGithubCockpit', {}, { key: { id: Number(repo.id) } });

    const triggeredRoutines: number[] = [];
    if (normalized.action === 'ci_fail' || normalized.action === 'pr_comment') {
      const targetTrigger = normalized.action === 'ci_fail' ? 'on_ci_fail' : 'on_pr_comment';
      const routines = await ctx.db.routine.where({
        repository_id: Number(repo.id),
        trigger_kind: targetTrigger,
      });
      for (const r of routines) {
        if (!r.enabled) continue;
        await ctx.run('runRoutineNow', { trigger_source: `webhook:${normalized.eventName}` }, { key: { id: Number(r.id) } });
        triggeredRoutines.push(Number(r.id));
      }
    }

    return ctx.json({
      ok: true,
      action: normalized.action,
      repoSlug: normalized.repoSlug,
      triggeredRoutines,
      summary: normalized.summary,
    });
  },
});
