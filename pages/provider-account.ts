/* A record page: its header and figures, the records that point at it as tabs, and beside them the record it belongs to, the one that is current and the rest of its fields. */
import { fields, header, page, related } from '@mistriwork/mistri/app';
import type { Page } from '../mistri-schema.d.ts';

export const providerAccountPage = page('provider_account', [
  header({ status: 'status', facts: ['cooldown_until'] }),
  fields(['sessions']),
  related('Sessions', 'session', 'provider_account_id', {
    show: ['title', 'workspace_id', 'status'],
    sort: 'created_at desc',
  }),
  fields(['provider', 'model_id', 'base_url', 'api_key_env', 'priority', 'requests_used'], {
    title: 'Provider account',
    region: 'aside',
  }),
], { listTabs: true }) satisfies Page;
