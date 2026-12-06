/* A record page: its header and figures, the records that point at it as tabs, and beside them the record it belongs to, the one that is current and the rest of its fields. */
import { current, fields, header, page, related } from '@mistriwork/mistri/app';
import type { Page } from '../mistri-schema.d.ts';

export const repositoryPage = page('repository', [
  header({ facts: ['slug', 'local_path', 'default_branch'] }),
  fields(['workspaces']),
  related('Workspaces', 'workspace', 'repository_id', {
    show: ['name', 'branch', 'base_branch', 'status'],
    sort: 'created_at desc',
  }),
  current('Current workspace', 'workspace', 'repository_id', {
    query: 'status = ready',
    sort: 'created_at desc',
    show: ['branch', 'base_branch'],
  }),
  fields(['setup_script', 'remote_url', 'active'], { title: 'Repository', region: 'aside' }),
], { listTabs: true }) satisfies Page;
