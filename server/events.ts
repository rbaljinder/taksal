/**
 * Taksal Typed Business Events (`server/events.ts`, Mistri 1.16.0 `defineEvent`).
 *
 * Wave 91:
 * Emitted by autonomous sweeps and consumed by durable human-in-the-loop workflows
 * in `jobs.ts` (`defineWorkflow` + `w.waitForApproval()`).
 */
import { defineEvent, int, shape, text } from '@mistriwork/mistri/commands';

export const PrCiAttentionEvent = defineEvent(
  'taksal.pr_ci_attention',
  shape({
    pr_number: int(),
    repo_slug: text({ max: 160 }),
    summary: text({ max: 320 }),
  }),
);
