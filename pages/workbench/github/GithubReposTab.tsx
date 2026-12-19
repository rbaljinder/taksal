/**
 * Wave 90: Watched Repositories & GitHub Discovery Tab (`pages/workbench/github/GithubReposTab.tsx`).
 * Extracted cleanly from `GithubCockpitView.tsx`.
 */
import { useState } from 'react';
import { TextField } from '@mistriwork/mistri/page';
import { UiIcon } from '../uiPrimitives.tsx';
import type {
  DiscoveredGithubRepoEntry,
  GithubPrRow,
  GithubRepoRow,
} from '../GithubCockpitView.tsx';

export interface GithubReposTabProps {
  readonly repositories: readonly GithubRepoRow[];
  readonly prs: readonly GithubPrRow[];
  readonly discoveredRepos: readonly DiscoveredGithubRepoEntry[];
  readonly busy: boolean;
  readonly onToggleWatchRepo: (repoId: number) => void;
  readonly onDiscoverRepos: (owner?: string) => void;
  readonly onRegisterRepo: (input: {
    slug: string;
    name?: string;
    defaultBranch?: string;
    remoteUrl?: string;
  }) => void;
}

export function GithubReposTab({
  repositories,
  prs,
  discoveredRepos,
  busy,
  onToggleWatchRepo,
  onDiscoverRepos,
  onRegisterRepo,
}: GithubReposTabProps) {
  const [manualSlug, setManualSlug] = useState('');
  const [manualBranch, setManualBranch] = useState('main');
  const [discoverOwner, setDiscoverOwner] = useState('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Registered Repositories List */}
      <div
        style={{
          border: '1px solid var(--line)',
          borderRadius: 'var(--radius)',
          background: 'var(--surface)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '9px 12px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--raised)',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          Registered Repositories — choose which repos feed your PR Cockpit &amp; Inbox
        </div>
        {repositories.map((repo) => {
          const isWatched = Boolean(repo.watched);
          const repoPrCount = prs.filter((p) => p.repo_slug.toLowerCase() === repo.slug.toLowerCase()).length;
          return (
            <div
              key={repo.id}
              style={{
                padding: '10px 12px',
                borderBottom: '1px solid var(--line)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>{repo.slug}</strong>
                  <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                    branch: {repo.default_branch}
                  </span>
                  <span className="tk-num" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    {repoPrCount} tracked PR{repoPrCount === 1 ? '' : 's'}
                  </span>
                </div>
                {repo.remote_url && (
                  <div style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', marginTop: 2 }}>
                    {repo.remote_url}
                  </div>
                )}
              </div>
              <button
                type="button"
                className={isWatched ? 'tk-btn-secondary' : 'tk-ghost tk-ghost-sm'}
                style={
                  isWatched
                    ? { color: 'var(--status-good)', borderColor: 'color-mix(in srgb, var(--status-good) 38%, transparent)' }
                    : undefined
                }
                disabled={busy}
                onClick={() => onToggleWatchRepo(repo.id)}
              >
                <UiIcon name={isWatched ? 'eye-active' : 'eye'} size={12} />
                <span>{isWatched ? 'Watching' : 'Watch Repo'}</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Add & Watch Repo + GitHub Discovery */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
        <form
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualSlug.trim()) return;
            onRegisterRepo({
              slug: manualSlug.trim(),
              defaultBranch: manualBranch.trim() || 'main',
            });
            setManualSlug('');
          }}
        >
          <strong style={{ fontSize: 12.5 }}>Add &amp; Watch GitHub Repository</strong>
          <TextField
            label="Repository (owner/repo)"
            value={manualSlug}
            onValueChange={setManualSlug}
            placeholder="rbaljinder/taksal"
          />
          <TextField
            label="Default branch"
            value={manualBranch}
            onValueChange={setManualBranch}
            placeholder="main"
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="tk-primary-cta" disabled={busy || !manualSlug.trim()}>
              + Add &amp; Watch
            </button>
          </div>
        </form>

        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <strong style={{ fontSize: 12.5 }}>Discover Repositories via GitHub CLI (`gh`)</strong>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <TextField
                label="Owner or org (optional)"
                value={discoverOwner}
                onValueChange={setDiscoverOwner}
                placeholder="leave empty for your account"
              />
            </div>
            <button
              type="button"
              className="tk-btn-secondary"
              disabled={busy}
              onClick={() => onDiscoverRepos(discoverOwner.trim() || undefined)}
            >
              Browse GitHub Repos
            </button>
          </div>
          {discoveredRepos.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflow: 'auto', marginTop: 4 }}>
              {discoveredRepos.map((dr) => (
                <div
                  key={dr.slug}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 8px',
                    borderRadius: 'var(--radius)',
                    background: 'var(--raised)',
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontFamily: 'var(--mono)' }}>{dr.slug}</div>
                    {dr.description && (
                      <div style={{ color: 'var(--ink-muted)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {dr.description}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    disabled={busy || dr.already_registered}
                    onClick={() =>
                      onRegisterRepo({
                        slug: dr.slug,
                        name: dr.name,
                        defaultBranch: dr.default_branch,
                        remoteUrl: dr.url,
                      })
                    }
                  >
                    {dr.already_registered ? 'Added' : 'Watch'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
