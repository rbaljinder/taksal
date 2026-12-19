/**
 * Wave 90: GitHub Actions Runs, Dispatch & Step Logs Viewer Tab (`pages/workbench/github/GithubActionsTab.tsx`).
 * Extracted cleanly from `GithubCockpitView.tsx`.
 */
import { useState } from 'react';
import { Select, TextField } from '@mistriwork/mistri/page';
import { UiIcon } from '../uiPrimitives.tsx';
import type {
  ActionRunDetailViewData,
  GithubRepoRow,
  WorkflowRunViewItem,
} from '../GithubCockpitView.tsx';

export interface GithubActionsTabProps {
  readonly actionsRepoSlug: string;
  readonly onChangeActionsRepoSlug: (slug: string) => void;
  readonly watchedRepos: readonly GithubRepoRow[];
  readonly repositories: readonly GithubRepoRow[];
  readonly defaultRepoId: number;
  readonly busy: boolean;
  readonly actionsRuns: readonly WorkflowRunViewItem[];
  readonly activeActionDetail: ActionRunDetailViewData | null;
  readonly workflowDispatches: readonly {
    readonly file: string;
    readonly name: string;
    readonly inputs: readonly { readonly name: string; readonly description: string; readonly defaultValue: string }[];
  }[];
  readonly activeActionArtifacts: readonly {
    readonly id: number;
    readonly name: string;
    readonly sizeBytes: number;
    readonly expired: boolean;
    readonly downloadUrl: string;
  }[];
  readonly onListActionsRuns?: (repoId: number, repoSlug?: string, branch?: string) => void;
  readonly onInspectActionJob?: (repoId: number, repoSlug: string, runId: number, jobId?: number) => void;
  readonly onCancelActionRun?: (repoId: number, repoSlug: string, runId: number) => void;
  readonly onDispatchWorkflow?: (
    repoId: number,
    repoSlug: string,
    workflowFile: string,
    ref: string,
    inputs: Record<string, string>,
  ) => void;
  readonly onJumpToCodeFile?: (filePath: string, line?: number) => void;
  readonly onSendCiLogToAgent?: (promptText: string) => void;
}

export function GithubActionsTab({
  actionsRepoSlug,
  onChangeActionsRepoSlug,
  watchedRepos,
  repositories,
  defaultRepoId,
  busy,
  actionsRuns,
  activeActionDetail,
  workflowDispatches,
  activeActionArtifacts,
  onListActionsRuns,
  onInspectActionJob,
  onCancelActionRun,
  onDispatchWorkflow,
  onJumpToCodeFile,
  onSendCiLogToAgent,
}: GithubActionsTabProps) {
  const [logSearch, setLogSearch] = useState('');
  const [selectedWorkflowFile, setSelectedWorkflowFile] = useState('');
  const [dispatchRef, setDispatchRef] = useState('main');
  const [dispatchInputValues, setDispatchInputValues] = useState<Record<string, string>>({});

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 13 }}>GitHub Actions Runs &amp; Step Logs</strong>
          {actionsRepoSlug && (
            <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--accent)' }}>
              {actionsRepoSlug}
            </span>
          )}
        </div>
        <button
          type="button"
          className="tk-btn-secondary"
          disabled={busy}
          onClick={() => {
            const targetRepo = watchedRepos[0] ?? repositories[0];
            if (!targetRepo) return;
            const slug = actionsRepoSlug || (targetRepo.slug.includes('/') ? targetRepo.slug : `rbaljinder/${targetRepo.slug}`);
            onChangeActionsRepoSlug(slug);
            onListActionsRuns?.(targetRepo.id, slug);
          }}
        >
          <UiIcon name="refresh" size={11} />
          <span>Refresh Runs</span>
        </button>
      </div>

      {/* Workflow Dispatch Launcher */}
      {onDispatchWorkflow && workflowDispatches.length > 0 && (() => {
        const activeWf =
          workflowDispatches.find((w) => w.file === selectedWorkflowFile) ?? workflowDispatches[0]!;
        return (
          <div
            style={{
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--raised)',
              padding: '8px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              fontSize: 11.5,
            }}
          >
            <span style={{ fontFamily: 'var(--mono)', fontSize: 10.5, fontWeight: 600, color: 'var(--ink-muted)' }}>
              DISPATCH WORKFLOW
            </span>
            <div className="tk-toolbar-select" style={{ width: 230 }}>
              <Select
                label="Workflow"
                labelHidden
                value={activeWf.file}
                onValueChange={(v) => setSelectedWorkflowFile(v)}
                options={workflowDispatches.map((w) => ({ value: w.file, label: w.name }))}
              />
            </div>
            <div className="tk-compact-field" style={{ width: 120 }}>
              <TextField
                label="Branch ref"
                labelHidden
                value={dispatchRef}
                onValueChange={setDispatchRef}
                placeholder="main"
              />
            </div>
            {activeWf.inputs.slice(0, 2).map((inp) => (
              <div key={inp.name} className="tk-compact-field" style={{ width: 145 }}>
                <TextField
                  label={inp.name}
                  labelHidden
                  value={dispatchInputValues[inp.name] ?? inp.defaultValue}
                  onValueChange={(val) =>
                    setDispatchInputValues((prev) => ({ ...prev, [inp.name]: val }))
                  }
                  placeholder={`${inp.name}=${inp.defaultValue || 'value'}`}
                />
              </div>
            ))}
            <button
              type="button"
              className="tk-primary-cta"
              style={{ padding: '4px 10px', fontSize: 11 }}
              disabled={busy}
              onClick={() => {
                const slug = actionsRepoSlug || watchedRepos[0]?.slug || 'rbaljinder/taksal';
                const payload: Record<string, string> = {};
                for (const inp of activeWf.inputs) {
                  payload[inp.name] = dispatchInputValues[inp.name] ?? inp.defaultValue;
                }
                onDispatchWorkflow(defaultRepoId, slug, activeWf.file, dispatchRef.trim() || 'main', payload);
              }}
            >
              Run Workflow
            </button>
          </div>
        );
      })()}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 0.9fr) minmax(0, 1.7fr)', gap: 12, alignItems: 'start' }}>
        {/* Left Rail: Workflow Runs */}
        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ padding: '7px 10px', borderBottom: '1px solid var(--line)', background: 'var(--raised)', fontSize: 11, fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--ink-muted)' }}>
            WORKFLOW RUNS ({actionsRuns.length})
          </div>
          {actionsRuns.length === 0 ? (
            <div style={{ padding: 14, fontSize: 12, color: 'var(--ink-muted)' }}>
              Click <strong>Refresh Runs</strong> or any PR check chip to inspect GitHub Actions runs &amp; logs.
            </div>
          ) : (
            actionsRuns.map((run) => {
              const isSelected = activeActionDetail?.runId === run.runId;
              const fail = run.conclusion === 'failure' || run.conclusion === 'timed_out';
              const pass = run.conclusion === 'success';
              return (
                <button
                  key={run.runId}
                  type="button"
                  onClick={() => {
                    const slug = actionsRepoSlug || watchedRepos[0]?.slug || 'rbaljinder/taksal';
                    onInspectActionJob?.(defaultRepoId, slug, run.runId);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '9px 11px',
                    border: 'none',
                    borderBottom: '1px solid var(--line)',
                    background: isSelected ? 'var(--raised)' : 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span
                      className="tk-dot"
                      style={{
                        background: fail
                          ? 'var(--status-critical)'
                          : pass
                            ? 'var(--status-good)'
                            : 'var(--status-warning)',
                      }}
                    />
                    <strong style={{ fontSize: 12, color: 'var(--ink)' }}>{run.workflowName}</strong>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {run.displayTitle}
                  </div>
                  <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                    #{run.runId} · {run.headBranch} · {run.conclusion || run.status}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Stage: Jobs, Steps, File:Line Annotations & Searchable Logs */}
        <div
          style={{
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            minWidth: 0,
          }}
        >
          {!activeActionDetail ? (
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '18px 4px' }}>
              Select a workflow run on the left to inspect its jobs, step statuses, error annotations, and full logs.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: 13 }}>
                    {activeActionDetail.workflowName} #{activeActionDetail.runId}
                  </strong>
                  <div style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)', marginTop: 2 }}>
                    {activeActionDetail.repoSlug} · {activeActionDetail.headBranch} · {activeActionDetail.conclusion || activeActionDetail.status}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {onSendCiLogToAgent && (
                    <button
                      type="button"
                      className="tk-primary-cta"
                      disabled={busy}
                      onClick={() => {
                        const annotLines = activeActionDetail.annotations
                          .map((a) => `- ${a.file}:${a.line} — ${a.message}`)
                          .join('\n');
                        onSendCiLogToAgent(
                          `Triage & fix GitHub Actions failure in ${activeActionDetail.workflowName} (#${activeActionDetail.runId}, branch \`${activeActionDetail.headBranch}\`):\n\n${annotLines ? `Parsed Annotations:\n${annotLines}\n\n` : ''}Log excerpt:\n\`\`\`\n${activeActionDetail.logText.slice(-2400)}\n\`\`\``,
                        );
                      }}
                    >
                      Send Failure to Agent
                    </button>
                  )}
                  {onCancelActionRun && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy}
                      onClick={() =>
                        onCancelActionRun(defaultRepoId, activeActionDetail.repoSlug, activeActionDetail.runId)
                      }
                    >
                      Cancel Run
                    </button>
                  )}
                </div>
              </div>

              {/* Jobs Selector + Steps Tree */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {activeActionDetail.jobs.map((job) => {
                  const isSel = activeActionDetail.selectedJobId === job.jobId;
                  const fail = job.conclusion === 'failure' || job.conclusion === 'timed_out';
                  const pass = job.conclusion === 'success';
                  return (
                    <button
                      key={job.jobId}
                      type="button"
                      className={isSel ? 'tk-btn-secondary' : 'tk-ghost tk-ghost-sm'}
                      style={{
                        fontFamily: 'var(--mono)',
                        fontSize: 11,
                        color: fail ? 'var(--status-critical)' : pass ? 'var(--status-good)' : 'var(--status-warning)',
                      }}
                      onClick={() =>
                        onInspectActionJob?.(defaultRepoId, activeActionDetail.repoSlug, activeActionDetail.runId, job.jobId)
                      }
                    >
                      {fail ? '×' : pass ? '✓' : '•'} {job.name}
                    </button>
                  );
                })}
              </div>

              {(() => {
                const selJob =
                  activeActionDetail.jobs.find((j) => j.jobId === activeActionDetail.selectedJobId) ??
                  activeActionDetail.jobs[0];
                if (!selJob || selJob.steps.length === 0) return null;
                return (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '6px 8px', borderRadius: 'var(--radius)', background: 'var(--raised)', border: '1px solid var(--line)' }}>
                    {selJob.steps.map((st) => {
                      const fail = st.conclusion === 'failure';
                      const pass = st.conclusion === 'success';
                      return (
                        <span
                          key={st.number}
                          style={{
                            fontSize: 10.5,
                            fontFamily: 'var(--mono)',
                            color: fail ? 'var(--status-critical)' : pass ? 'var(--status-good)' : 'var(--ink-muted)',
                          }}
                        >
                          {st.number}. {fail ? '×' : pass ? '✓' : '·'} {st.name}
                        </span>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Clickable File:Line Error Annotations */}
              {activeActionDetail.annotations.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ fontSize: 10.5, fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--status-critical)' }}>
                    PARSED FILE:LINE ANNOTATIONS ({activeActionDetail.annotations.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {activeActionDetail.annotations.slice(0, 6).map((a, ai) => (
                      <div
                        key={`${a.file}:${a.line}:${ai}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '5px 8px',
                          borderRadius: 'var(--radius)',
                          border: '1px solid var(--line)',
                          background: 'var(--raised)',
                          fontSize: 11,
                          fontFamily: 'var(--mono)',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <strong style={{ color: 'var(--status-critical)' }}>
                            {a.file}:{a.line}
                          </strong>{' '}
                          <span style={{ color: 'var(--ink-muted)' }}>{a.message}</span>
                        </span>
                        {onJumpToCodeFile && (
                          <button
                            type="button"
                            className="tk-ghost tk-ghost-sm"
                            style={{ fontSize: 10.5, flexShrink: 0 }}
                            onClick={() => onJumpToCodeFile(a.file, a.line)}
                          >
                            Open Line
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CI Run Artifacts (Playwright reports, JUnit XML, coverage) */}
              {activeActionArtifacts.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 10.5, fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--ink-muted)' }}>
                    ARTIFACTS ({activeActionArtifacts.length}):
                  </span>
                  {activeActionArtifacts.map((art) => (
                    <a
                      key={art.id}
                      href={art.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tk-ghost tk-ghost-sm"
                      style={{
                        fontFamily: 'var(--mono)',
                        fontSize: 10.5,
                        textDecoration: 'none',
                        border: '1px solid var(--line)',
                        padding: '2px 7px',
                      }}
                      title={`Open CI artifact ${art.name}`}
                    >
                      {art.name} · {Math.max(1, Math.round(art.sizeBytes / 1024))} KB
                    </a>
                  ))}
                </div>
              )}

              {/* Searchable Step Logs */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="tk-compact-field" style={{ width: 260 }}>
                  <TextField
                    label="Filter step logs"
                    labelHidden
                    value={logSearch}
                    onValueChange={setLogSearch}
                    placeholder="Filter logs (e.g. error, failed, providers.ts)…"
                  />
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: '10px 12px',
                    border: '1px solid var(--line)',
                    borderRadius: 'var(--radius)',
                    background: 'var(--ground)',
                    fontFamily: 'var(--mono)',
                    fontSize: 11,
                    lineHeight: 1.45,
                    maxHeight: 280,
                    overflow: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {activeActionDetail.logText
                    .split('\n')
                    .filter((ln) => !logSearch.trim() || ln.toLowerCase().includes(logSearch.trim().toLowerCase()))
                    .map((ln, li) => (
                      <div
                        key={li}
                        style={{
                          color: /error|fail|✖|::error/i.test(ln)
                            ? 'var(--status-critical)'
                            : /✔|ok\b|pass/i.test(ln)
                              ? 'var(--status-good)'
                              : 'var(--ink)',
                        }}
                      >
                        {ln || ' '}
                      </div>
                    ))}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
