import { isWebService, preferredPreview } from './previewServices.ts';
/**
 * Built-In Browser Preview Pane for session-scoped test apps, dev servers, and Docker web services.
 *
 * Works cleanly both locally and on remote devboxes under Mistri 1.5.1's strict CSP
 * (`frame-src 'self' blob:` + `img-src 'self' data: blob:`):
 * - HTML Snapshot Mode renders live loopback responses inside an opaque-origin `blob:` iframe
 *   with responsive viewport presets (`Full | 1280 | 768 | 390`).
 * - Live Render (Playwright) Mode captures a real headless Chromium viewport screenshot plus
 *   browser `console.error`, `pageerror`, and 4xx/5xx failed network requests — with one-click
 *   `Send Errors to Agent` feedback!
 */
import { useEffect, useRef, useState } from 'react';
import type { AgentArtifact } from '@mistriwork/agent-ui/artifacts';
import { layoutPoint, TextField } from '@mistriwork/mistri/page';
import { SessionArtifactCanvas } from './SessionArtifactCanvas.tsx';
import {
  buildLivePreviewErrorsPrompt,
  buildPickedElementPrompt,
  buildSourceSearchQueryForPickedElement,
  injectDomPickerIntoHtml,
  injectPreviewErrorCaptureIntoHtml,
  parseDomPickMessage,
  parsePreviewErrorMessage,
  type PickedDomElement,
  type PreviewRuntimeErrorEvent,
} from './previewDomPicker.ts';
import { statusDotColor, UiIcon } from './uiPrimitives.tsx';

export interface SessionProcessRow {
  readonly id: number;
  readonly session_id: number;
  readonly workspace_id: number;
  readonly kind: string;
  readonly name: string;
  readonly command: string;
  readonly pid: number | null;
  readonly container_id: string | null;
  readonly compose_project: string | null;
  readonly port: number | null;
  readonly preview_url: string | null;
  readonly status: string;
  readonly log_tail: string | null;
}

export interface PreviewSnapshotState {
  readonly url: string;
  readonly ok: boolean;
  readonly statusCode: number;
  readonly title: string;
  readonly html: string;
  readonly elapsedMs: number;
  readonly consoleErrors: readonly string[];
  readonly failedRequests: readonly string[];
  readonly consoleEntries?: readonly { readonly level: string; readonly text: string }[];
  readonly networkEntries?: readonly { readonly method: string; readonly url: string; readonly status: number; readonly failed: boolean }[];
  readonly screenshotDataUrl: string | null;
  readonly error?: string;
}

export interface VisualSnapshotRow {
  readonly id: number;
  readonly session_id: number;
  readonly workspace_id: number;
  readonly process_id: number | null;
  readonly label: string;
  readonly url: string;
  readonly viewport: string;
  readonly width: number;
  readonly height: number;
  readonly color_scheme: string;
  readonly http_status: number | null;
  readonly console_errors_count: number | null;
  readonly failed_requests_count: number | null;
  readonly diagnostics_json: string | null;
  readonly image_data_url: string | null;
  readonly created_by: string;
  readonly created_at: string;
}

type ViewportPreset = 'full' | 'desktop' | 'tablet' | 'mobile';
const VIEWPORT_WIDTHS: Record<ViewportPreset, string> = {
  full: '100%',
  desktop: '1280px',
  tablet: '768px',
  mobile: '390px',
};

export interface AppPreviewPaneProps {
  readonly processes: readonly SessionProcessRow[];
  readonly visualSnapshots: readonly VisualSnapshotRow[];
  readonly selectedProcessId?: number;
  readonly previewPath: string;
  readonly snapshot: PreviewSnapshotState | null;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly onBackToDiffs: () => void;
  readonly onSelectProcess: (id: number) => void;
  readonly onPreviewPathChange: (path: string) => void;
  readonly onRefreshPreview: (opts: { captureScreenshot: boolean; viewportWidth?: number }) => void;
  readonly onInteractPreview?: (opts: {
    action: 'navigate' | 'click' | 'fill' | 'scroll' | 'reload';
    x?: number;
    y?: number;
    selector?: string;
    value?: string;
    viewportWidth?: number;
  }) => void;
  readonly onCaptureAllViewports: () => void;
  readonly onRunVerifySpec: () => void;
  readonly onStartService: (proc?: SessionProcessRow) => void;
  readonly onStopService: (id: number) => void;
  readonly onSendErrorsToAgent: (summary: string) => void;
  readonly onOpenProcessesDrawer: () => void;
  readonly onJumpToSourceQuery?: (query: string) => void;
  readonly sessionArtifacts?: readonly AgentArtifact[];
  readonly selectedArtifactId?: string | null;
  readonly selectedArtifactVersionId?: string | null;
  readonly onSelectArtifact?: (artifactId: string, versionId?: string) => void;
}

export function AppPreviewPane({
  processes,
  visualSnapshots,
  selectedProcessId,
  previewPath,
  snapshot,
  loading,
  busy,
  onBackToDiffs,
  onSelectProcess,
  onPreviewPathChange,
  onRefreshPreview,
  onInteractPreview,
  onCaptureAllViewports,
  onRunVerifySpec,
  onStartService,
  onStopService,
  onSendErrorsToAgent,
  onOpenProcessesDrawer,
  onJumpToSourceQuery,
  sessionArtifacts = [],
  selectedArtifactId,
  selectedArtifactVersionId,
  onSelectArtifact,
}: AppPreviewPaneProps) {
  const [renderMode, setRenderMode] = useState<'html' | 'screenshot' | 'gallery' | 'artifacts'>('html');
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'desktop' | 'tablet' | 'mobile'>('all');
  const [compareBeforeAfter, setCompareBeforeAfter] = useState(false);
  const [viewport, setViewport] = useState<ViewportPreset>('full');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [lightboxSnap, setLightboxSnap] = useState<VisualSnapshotRow | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'none' | 'console' | 'network'>('none');
  const [curtainPct, setCurtainPct] = useState(50);
  const [pickElementMode, setPickElementMode] = useState(false);
  const [pickedElement, setPickedElement] = useState<PickedDomElement | null>(null);
  const [liveRuntimeErrors, setLiveRuntimeErrors] = useState<readonly PreviewRuntimeErrorEvent[]>([]);

  // Switch directly into Artifacts mode when a user clicks an artifact chip from chat.
  useEffect(() => {
    if (selectedArtifactId && sessionArtifacts.some((a) => a.id === selectedArtifactId)) {
      setRenderMode('artifacts');
    }
  }, [selectedArtifactId, selectedArtifactVersionId, sessionArtifacts]);

  const activeArtifact =
    sessionArtifacts.find((a) => a.id === selectedArtifactId) ?? sessionArtifacts[sessionArtifacts.length - 1] ?? null;

  const webCandidates = processes.filter(isWebService);
  const activeProc = preferredPreview(webCandidates, selectedProcessId);
  const canvas = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(0);
  useEffect(() => {
    if (!canvas.current) return;
    const observer = new ResizeObserver(([entry]) => setCanvasWidth(Math.floor(entry.contentRect.width)));
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  const requestedWidth = viewport === 'full' ? canvasWidth : parseInt(VIEWPORT_WIDTHS[viewport], 10);

  useEffect(() => {
    setLiveRuntimeErrors([]);
    if (!snapshot?.html) {
      setBlobUrl(null);
      return;
    }
    const withErrors = injectPreviewErrorCaptureIntoHtml(snapshot.html);
    const htmlSource = pickElementMode ? injectDomPickerIntoHtml(withErrors) : withErrors;
    const url = URL.createObjectURL(new Blob([htmlSource], { type: 'text/html;charset=utf-8' }));
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [snapshot?.html, pickElementMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onMsg = (ev: MessageEvent) => {
      if (pickElementMode) {
        const picked = parseDomPickMessage(ev.data);
        if (picked) setPickedElement(picked);
      }
      const runtimeErr = parsePreviewErrorMessage(ev.data);
      if (runtimeErr) {
        setLiveRuntimeErrors((prev) => {
          if (prev.some((e) => e.kind === runtimeErr.kind && e.message === runtimeErr.message)) return prev;
          return [...prev, runtimeErr].slice(-20);
        });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [pickElementMode]);

  const errorCount = (snapshot?.consoleErrors.length ?? 0) + (snapshot?.failedRequests.length ?? 0) + liveRuntimeErrors.length;
  const isRunning = activeProc && (activeProc.status === 'healthy' || activeProc.status === 'running' || activeProc.status === 'starting');
  const filteredGallery = visualSnapshots.filter((s) => galleryFilter === 'all' || s.viewport === galleryFilter);

  const triggerVerify = (mode: 'html' | 'screenshot' = renderMode === 'screenshot' ? 'screenshot' : 'html') => {
    const vpW = Math.min(1440, Math.max(360, requestedWidth || 1280));
    onRefreshPreview({ captureScreenshot: mode === 'screenshot', viewportWidth: vpW });
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Studio Browser Chrome Toolbar */}
      <div
        className="tk-chrome-rail"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '5px 12px',
          borderBottom: '1px solid var(--line)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 100%', minWidth: 0, flexWrap: 'wrap' }}>
          <button type="button" className="tk-ghost tk-ghost-sm" onClick={onBackToDiffs}>
            <UiIcon name="arrow-left" size={12} />
            <span>Diffs</span>
          </button>

          {activeProc && <span className="tk-num" role="status">{activeProc.status}
            {canvasWidth > 0 && <> · {Math.min(requestedWidth, canvasWidth)}px
              {requestedWidth > canvasWidth ? ` of ${requestedWidth}px` : ''}</>}</span>}
          {webCandidates.length > 0 && (
            <div className="tk-seg-track" style={{ flexWrap: 'wrap', maxWidth: '100%' }}>
              {webCandidates.map((proc) => (
                <button
                  key={proc.id}
                  type="button"
                  className="tk-seg tk-num"
                  data-active={activeProc?.id === proc.id ? 'true' : undefined}
                  onClick={() => onSelectProcess(proc.id)}
                  title={`${proc.name} (${proc.kind}) · ${proc.status}`}
                >
                  <span
                    style={{
                      display: 'inline-block',
                      width: 6,
                      height: 6,
                      borderRadius: 'var(--radius)',
                      background:
                        proc.status === 'healthy'
                          ? 'var(--status-good)'
                          : proc.status === 'running' || proc.status === 'starting'
                            ? 'var(--status-info)'
                            : statusDotColor(proc.status),
                      marginRight: 4,
                    }}
                  />
                  {proc.name}
                  {proc.port ? ` :${proc.port}` : ''}
                </button>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: '1 1 130px', maxWidth: 220, minWidth: 110 }}>
            <form
              className="tk-compact-field"
              style={{ flex: 1, minWidth: 0 }}
              onSubmit={(e) => {
                e.preventDefault();
                triggerVerify();
              }}
            >
              <TextField
                label="Preview path"
                labelHidden
                value={previewPath}
                onValueChange={onPreviewPathChange}
                placeholder="/ (path)"
              />
            </form>

            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              disabled={loading || !activeProc}
              onClick={() => triggerVerify()}
              title="Reload & verify preview"
              aria-label="Reload preview"
            >
              <UiIcon name="refresh" size={12} />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, maxWidth: '100%', flexWrap: 'wrap' }}>
          <div className="tk-seg-track">
            <button
              type="button"
              className="tk-seg"
              data-active={renderMode === 'html' ? 'true' : undefined}
              onClick={() => {
                setRenderMode('html');
                if (activeProc && isRunning) triggerVerify('html');
              }}
            >
              HTML
            </button>
            <button
              type="button"
              className="tk-seg"
              data-active={renderMode === 'screenshot' ? 'true' : undefined}
              onClick={() => {
                setRenderMode('screenshot');
                if (activeProc && isRunning) triggerVerify('screenshot');
              }}
              title="Render with headless Chromium & capture console errors"
            >
              Live Verify
            </button>
            <button
              type="button"
              className="tk-seg tk-num"
              data-active={renderMode === 'gallery' ? 'true' : undefined}
              onClick={() => setRenderMode('gallery')}
              title="Multi-viewport visual proof captured by agent or operator"
            >
              Gallery{visualSnapshots.length > 0 ? ` (${visualSnapshots.length})` : ''}
            </button>
            <button
              type="button"
              className="tk-seg tk-num"
              data-active={renderMode === 'artifacts' ? 'true' : undefined}
              onClick={() => setRenderMode('artifacts')}
              title="Inspect versioned HTML, SVG, CSV table, chart, and Markdown artifacts extracted from this session"
            >
              Artifacts{sessionArtifacts.length > 0 ? ` (${sessionArtifacts.length})` : ''}
            </button>
          </div>

          {renderMode !== 'gallery' && renderMode !== 'artifacts' && (isRunning || Boolean(snapshot?.html)) && (
            <div className="tk-seg-track">
              {(['full', 'desktop', 'tablet', 'mobile'] as const).map((vp) => (
                <button
                  key={vp}
                  type="button"
                  className="tk-seg"
                  data-active={viewport === vp ? 'true' : undefined}
                  onClick={() => setViewport(vp)}
                >
                  {vp === 'full' ? 'Full' : vp === 'desktop' ? '1280' : vp === 'tablet' ? '768' : '390'}
                </button>
              ))}
            </div>
          )}

          {renderMode === 'html' && Boolean(snapshot?.html) && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              data-active={pickElementMode ? 'true' : undefined}
              onClick={() => {
                setPickElementMode((v) => {
                  const next = !v;
                  if (!next) setPickedElement(null);
                  return next;
                });
              }}
              title="Click any DOM element inside the preview to capture its selector, styles, and text for the agent"
            >
              {pickElementMode ? 'Picking Element…' : 'Pick Element'}
            </button>
          )}

          {isRunning && (
            <button
              type="button"
              className="tk-btn-secondary"
              style={{ padding: '3px 8px', fontSize: 11 }}
              disabled={busy}
              onClick={() => {
                onCaptureAllViewports();
                setRenderMode('gallery');
              }}
              title="Capture Desktop (1280), Tablet (768), and Mobile (390) screenshots + console telemetry"
            >
              Capture 3 Viewports
            </button>
          )}

          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            disabled={busy}
            onClick={onRunVerifySpec}
            title="Run repo-native SPEC.md verification (code diff hygiene + shell checks + viewports)"
          >
            Verify Spec
          </button>

          {activeProc && (
            isRunning ? (
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                disabled={busy}
                onClick={() => onStopService(activeProc.id)}
              >
                Stop
              </button>
            ) : (
              <button
                type="button"
                className="tk-primary-cta"
                disabled={busy}
                onClick={() => onStartService(activeProc)}
              >
                Start App
              </button>
            )
          )}
        </div>
      </div>

      {pickElementMode && renderMode === 'html' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '6px 14px',
            borderBottom: '1px solid var(--line)',
            background: 'var(--accent-soft)',
            fontSize: 11.5,
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
            <span className="tk-badge" style={{ fontSize: 10, fontFamily: 'var(--mono)', color: 'var(--accent)' }}>
              DOM PICKER
            </span>
            {pickedElement ? (
              <>
                <code style={{ fontSize: 11, fontFamily: 'var(--mono)' }}>{pickedElement.selector}</code>
                <span className="tk-num" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                  {pickedElement.rect.width}×{pickedElement.rect.height}px
                </span>
                {pickedElement.text && (
                  <span style={{ fontSize: 11, color: 'var(--ink-muted)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    &ldquo;{pickedElement.text}&rdquo;
                  </span>
                )}
              </>
            ) : (
              <span style={{ color: 'var(--ink-muted)' }}>
                Hover and click any element inside the preview below to capture its selector &amp; styles.
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {pickedElement && onJumpToSourceQuery && (
              <button
                type="button"
                className="tk-btn-secondary"
                style={{ padding: '3px 9px', fontSize: 11 }}
                disabled={busy}
                onClick={() => {
                  const query = buildSourceSearchQueryForPickedElement(pickedElement);
                  onJumpToSourceQuery(query);
                  setPickElementMode(false);
                }}
              >
                Jump to Source
              </button>
            )}
            {pickedElement && (
              <button
                type="button"
                className="tk-primary-cta"
                style={{ padding: '3px 9px', fontSize: 11 }}
                disabled={busy}
                onClick={() => {
                  const prompt = buildPickedElementPrompt(pickedElement, {
                    url: snapshot?.url,
                    consoleErrors: snapshot?.consoleErrors,
                    failedRequests: snapshot?.failedRequests,
                  });
                  onSendErrorsToAgent(prompt);
                  setPickElementMode(false);
                }}
              >
                Send Element to Agent →
              </button>
            )}
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => {
                setPickElementMode(false);
                setPickedElement(null);
              }}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Diagnostic Telemetry Strip (HTTP status + Console / Network errors -> Send to Agent) */}
      {snapshot && renderMode !== 'gallery' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '6px 14px',
            borderBottom: '1px solid var(--line)',
            background:
              errorCount > 0 || !snapshot.ok
                ? 'color-mix(in srgb, var(--status-critical) 8%, var(--surface))'
                : 'var(--raised)',
            fontSize: 11.5,
            flexShrink: 0,
          }}
        >
          <div className="tk-num" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span
              style={{
                fontFamily: 'var(--mono)',
                fontWeight: 600,
                color: snapshot.ok ? 'var(--status-good)' : 'var(--status-critical)',
              }}
            >
              {snapshot.statusCode ? `HTTP ${snapshot.statusCode}` : 'OFFLINE'}
            </span>
            <span style={{ color: 'var(--ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {snapshot.title} · {snapshot.url} · {snapshot.elapsedMs}ms
            </span>
            {errorCount > 0 && (
              <span className="tk-needs-help-pill" data-tone="critical">
                <UiIcon name="alert" size={10} />
                <span>{errorCount} runtime issue{errorCount === 1 ? '' : 's'}</span>
              </span>
            )}
          </div>
          {errorCount > 0 && (
            <button
              type="button"
              className="tk-primary-cta"
              style={{ padding: '3px 9px', fontSize: 11 }}
              disabled={busy}
              onClick={() => {
                const lines = [
                  `Runtime preview verification failed on ${snapshot.url} (HTTP ${snapshot.statusCode}):`,
                  ...snapshot.consoleErrors.map((e) => `- [console] ${e}`),
                  ...snapshot.failedRequests.map((r) => `- [network] ${r}`),
                  'Please inspect the root cause, fix it in the worktree, and verify.',
                ];
                onSendErrorsToAgent(lines.join('\n'));
              }}
            >
              Send Errors to Agent
            </button>
          )}
        </div>
      )}

      {liveRuntimeErrors.length > 0 && renderMode !== 'artifacts' && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '6px 14px',
            borderBottom: '1px solid color-mix(in srgb, var(--status-critical) 35%, var(--line))',
            background: 'color-mix(in srgb, var(--status-critical) 9%, var(--surface))',
            fontSize: 11.5,
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
            <span className="tk-badge" style={{ color: 'var(--status-critical)', fontFamily: 'var(--mono)', fontSize: 10 }}>
              {liveRuntimeErrors.length} LIVE ERROR{liveRuntimeErrors.length === 1 ? '' : 'S'}
            </span>
            <span style={{ color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {liveRuntimeErrors[liveRuntimeErrors.length - 1]?.message}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="tk-primary-cta"
              style={{ padding: '3px 9px', fontSize: 11 }}
              disabled={busy}
              onClick={() => onSendErrorsToAgent(buildLivePreviewErrorsPrompt(liveRuntimeErrors, snapshot?.url))}
            >
              Send Errors to Agent
            </button>
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => setLiveRuntimeErrors([])}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Main Browser Canvas */}
      <div
        ref={canvas}
        className="tk-canvas"
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding:
            renderMode === 'gallery' || renderMode === 'artifacts'
              ? 14
              : viewport === 'full' && !snapshot?.screenshotDataUrl
                ? 0
                : 16,
          display: 'flex',
          flexDirection: 'column',
          alignItems: renderMode === 'gallery' || renderMode === 'artifacts' ? 'stretch' : 'center',
        }}
      >
        {renderMode === 'artifacts' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
            {sessionArtifacts.length > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {sessionArtifacts.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    className="tk-seg"
                    data-active={activeArtifact?.id === art.id ? 'true' : undefined}
                    onClick={() => onSelectArtifact?.(art.id, art.versions?.[art.versions.length - 1]?.id)}
                  >
                    {art.title}
                    {art.versions && art.versions.length > 1 ? ` (v${art.versions.length})` : ''}
                  </button>
                ))}
              </div>
            )}
            {activeArtifact ? (
              <SessionArtifactCanvas
                artifact={activeArtifact}
                activeVersionId={
                  selectedArtifactVersionId &&
                  activeArtifact.versions?.some((v) => v.id === selectedArtifactVersionId)
                    ? selectedArtifactVersionId
                    : undefined
                }
                onVersionChange={(versionId) => onSelectArtifact?.(activeArtifact.id, versionId)}
                onClose={() => setRenderMode('html')}
              />
            ) : (
              <div
                style={{
                  padding: 28,
                  border: '1px dashed var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--ink-muted)',
                }}
              >
                No session artifacts yet. Ask the agent to generate an HTML prototype, SVG diagram, CSV table, chart JSON, or titled Markdown brief to inspect and version it here.
              </div>
            )}
          </div>
        ) : renderMode === 'gallery' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div className="tk-seg-track">
                {(['all', 'desktop', 'tablet', 'mobile'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className="tk-seg"
                    data-active={galleryFilter === f ? 'true' : undefined}
                    onClick={() => setGalleryFilter(f)}
                  >
                    {f === 'all' ? `All (${visualSnapshots.length})` : f[0]!.toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  data-active={compareBeforeAfter ? 'true' : undefined}
                  onClick={() => setCompareBeforeAfter((v) => !v)}
                  title="Compare earliest vs latest capture for the active filter"
                >
                  Before / After
                </button>
                <button
                  type="button"
                  className="tk-primary-cta"
                  style={{ padding: '3px 9px', fontSize: 11 }}
                  disabled={busy || !isRunning}
                  onClick={onCaptureAllViewports}
                >
                  Capture 1280 / 768 / 390
                </button>
              </div>
            </div>

            {filteredGallery.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  border: '1px dashed var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--ink-muted)',
                }}
              >
                No multi-viewport captures yet. Start a session app and click <strong>Capture 3 Viewports</strong> (or let the agent call <code>capture_preview</code>).
              </div>
            ) : compareBeforeAfter && filteredGallery.length >= 2 ? (
              (() => {
                const beforeItem = filteredGallery[filteredGallery.length - 1]!;
                const afterItem = filteredGallery[0]!;
                const canCurtain = Boolean(beforeItem.image_data_url && afterItem.image_data_url);
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {canCurtain && (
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
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '6px 10px',
                            borderBottom: '1px solid var(--line)',
                            background: 'var(--raised)',
                            fontSize: 11,
                            flexWrap: 'wrap',
                          }}
                        >
                          <strong>
                            Visual Curtain Diff ({curtainPct}% After · {100 - curtainPct}% Before)
                          </strong>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {[0, 25, 50, 75, 100].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                className="tk-ghost tk-ghost-sm tk-num"
                                data-active={curtainPct === pct ? 'true' : undefined}
                                onClick={() => setCurtainPct(pct)}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                        </div>
                        <div
                          style={{
                            position: 'relative',
                            width: '100%',
                            cursor: 'ew-resize',
                            userSelect: 'none',
                            background: 'var(--ground)',
                          }}
                          onPointerDown={(ev) => {
                            const pt = layoutPoint(ev, ev.currentTarget);
                            if (!pt) return;
                            const w = Math.max(1, ev.currentTarget.clientWidth);
                            setCurtainPct(Math.max(0, Math.min(100, Math.round((pt.x / w) * 100))));
                          }}
                          onPointerMove={(ev) => {
                            if (ev.buttons !== 1) return;
                            const pt = layoutPoint(ev, ev.currentTarget);
                            if (!pt) return;
                            const w = Math.max(1, ev.currentTarget.clientWidth);
                            setCurtainPct(Math.max(0, Math.min(100, Math.round((pt.x / w) * 100))));
                          }}
                          title="Click or drag horizontally to wipe between Before and After screenshots"
                        >
                          <img
                            src={beforeItem.image_data_url!}
                            alt={`Before: ${beforeItem.label}`}
                            style={{ width: '100%', height: 'auto', display: 'block', pointerEvents: 'none' }}
                          />
                          <img
                            src={afterItem.image_data_url!}
                            alt={`After: ${afterItem.label}`}
                            style={{
                              position: 'absolute',
                              inset: 0,
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                              objectPosition: 'top',
                              clipPath: `inset(0 ${100 - curtainPct}% 0 0)`,
                              pointerEvents: 'none',
                            }}
                          />
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              bottom: 0,
                              left: `${curtainPct}%`,
                              width: 2,
                              background: 'var(--accent)',
                              pointerEvents: 'none',
                            }}
                          />
                        </div>
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                      {[
                        { tag: 'Before (Earlier)', item: beforeItem },
                        { tag: 'After (Latest)', item: afterItem },
                      ].map(({ tag, item }) => (
                        <div
                          key={`${tag}-${item.id}`}
                          style={{
                            border: '1px solid var(--line)',
                            borderRadius: 'var(--radius)',
                            background: 'var(--surface)',
                            overflow: 'hidden',
                            display: 'flex',
                            flexDirection: 'column',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '6px 10px',
                              borderBottom: '1px solid var(--line)',
                              fontSize: 11,
                            }}
                          >
                            <strong>{tag} · {item.viewport} ({item.width}×{item.height})</strong>
                            <span className="tk-badge">{item.created_by}</span>
                          </div>
                          {item.image_data_url ? (
                            <img
                              src={item.image_data_url}
                              alt={item.label}
                              style={{ width: '100%', height: 'auto', display: 'block' }}
                            />
                          ) : (
                            <div style={{ padding: 16, fontSize: 11.5, color: 'var(--ink-muted)' }}>
                              HTTP {item.http_status ?? 200} (no image captured)
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                {filteredGallery.slice(0, 9).map((snap) => {
                  const snapErrs = (snap.console_errors_count ?? 0) + (snap.failed_requests_count ?? 0);
                  return (
                    <div
                      key={snap.id}
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 'var(--radius)',
                        background: 'var(--surface)',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          padding: '6px 10px',
                          borderBottom: '1px solid var(--line)',
                          background: 'var(--raised)',
                          fontSize: 11,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                          <strong style={{ textTransform: 'capitalize' }}>{snap.viewport}</strong>
                          <span className="tk-num" style={{ fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>
                            {snap.width}×{snap.height}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span className="tk-badge">{snap.created_by}</span>
                          <span
                            className="tk-num"
                            style={{
                              fontFamily: 'var(--mono)',
                              fontWeight: 600,
                              color: snapErrs > 0 ? 'var(--status-critical)' : 'var(--status-good)',
                            }}
                          >
                            {snap.http_status ?? 200} · {snapErrs} err
                          </span>
                        </div>
                      </div>
                      {snap.image_data_url ? (
                        <button
                          type="button"
                          onClick={() => setLightboxSnap(snap)}
                          style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'zoom-in', width: '100%', display: 'block' }}
                          title="Click to inspect full-size screenshot"
                        >
                          <img
                            src={snap.image_data_url}
                            alt={snap.label}
                            style={{ width: '100%', height: 170, objectFit: 'cover', objectPosition: 'top', display: 'block' }}
                          />
                        </button>
                      ) : (
                        <div style={{ padding: 18, fontSize: 11.5, color: 'var(--ink-muted)' }}>
                          Verified {snap.url} (HTTP {snap.http_status ?? 200})
                        </div>
                      )}
                      <div
                        style={{
                          padding: '5px 10px',
                          borderTop: '1px solid var(--line)',
                          fontSize: 10.5,
                          color: 'var(--ink-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={snap.label}
                      >
                        {snap.label} · {snap.color_scheme}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : !activeProc ? (
          <div
            style={{
              margin: 'auto',
              maxWidth: 440,
              padding: 28,
              border: '1px dashed var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 13.5 }}>No session app or container running yet</strong>
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              Launch a test server, Vite/Next dev app, or Docker container scoped to this worktree&apos;s isolated port range, then inspect it live here.
            </span>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 4 }}>
              <button type="button" className="tk-primary-cta" disabled={busy} onClick={() => onStartService()}>
                Start Demo HTTP App
              </button>
              <button type="button" className="tk-btn-secondary" onClick={onOpenProcessesDrawer}>
                Open Processes Drawer
              </button>
            </div>
          </div>
        ) : loading ? (
          <div style={{ margin: 'auto', fontSize: 12.5, color: 'var(--ink-muted)' }}>
            Connecting to {activeProc.preview_url || `http://127.0.0.1:${activeProc.port}`}…
          </div>
        ) : snapshot?.error ? (
          <div
            style={{
              margin: 'auto',
              maxWidth: 480,
              padding: 24,
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 13, color: 'var(--ink)' }}>
              {activeProc.name} (:{activeProc.port}) is not listening yet
            </strong>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{snapshot.error}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="tk-primary-cta"
                disabled={busy}
                onClick={() => onStartService(activeProc)}
              >
                Start {activeProc.name}
              </button>
              <button type="button" className="tk-btn-secondary" onClick={() => triggerVerify()}>
                Retry
              </button>
              <button type="button" className="tk-ghost" onClick={onOpenProcessesDrawer}>
                View Logs
              </button>
            </div>
          </div>
        ) : renderMode === 'screenshot' && snapshot?.screenshotDataUrl ? (
          <div style={{ width: VIEWPORT_WIDTHS[viewport], maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              style={{
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius)',
                overflow: 'hidden',
                background: 'var(--surface)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '5px 10px',
                  borderBottom: '1px solid var(--line)',
                  background: 'var(--raised)',
                  fontSize: 11,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
                  Interactive Playwright · click anywhere on the render to dispatch a real click
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {onInteractPreview && (
                    <button
                      type="button"
                      className="tk-ghost tk-ghost-sm"
                      disabled={busy || loading}
                      onClick={() => {
                        const vpW = Math.min(1440, Math.max(360, requestedWidth || 1280));
                        onInteractPreview({ action: 'scroll', y: 360, viewportWidth: vpW });
                      }}
                    >
                      Scroll ↓
                    </button>
                  )}
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    data-active={inspectorTab === 'console' ? 'true' : undefined}
                    onClick={() => setInspectorTab((t) => (t === 'console' ? 'none' : 'console'))}
                  >
                    Console ({snapshot.consoleEntries?.length ?? snapshot.consoleErrors.length})
                  </button>
                  <button
                    type="button"
                    className="tk-ghost tk-ghost-sm"
                    data-active={inspectorTab === 'network' ? 'true' : undefined}
                    onClick={() => setInspectorTab((t) => (t === 'network' ? 'none' : 'network'))}
                  >
                    Network ({snapshot.networkEntries?.length ?? snapshot.failedRequests.length})
                  </button>
                </div>
              </div>
              <img
                src={snapshot.screenshotDataUrl}
                alt={`Live browser render of ${snapshot.url}`}
                style={{ width: '100%', height: 'auto', display: 'block', cursor: onInteractPreview ? 'crosshair' : 'default' }}
                onClick={(ev) => {
                  if (!onInteractPreview || busy || loading) return;
                  const pt = layoutPoint(ev, ev.currentTarget);
                  if (!pt) return;
                  const vpW = Math.min(1440, Math.max(360, requestedWidth || 1280));
                  const vpH = 700;
                  const imgW = Math.max(1, ev.currentTarget.clientWidth);
                  const imgH = Math.max(1, ev.currentTarget.clientHeight);
                  onInteractPreview({
                    action: 'click',
                    x: Math.round((pt.x / imgW) * vpW),
                    y: Math.round((pt.y / imgH) * vpH),
                    viewportWidth: vpW,
                  });
                }}
              />
            </div>

            {inspectorTab !== 'none' && (
              <div
                style={{
                  border: '1px solid var(--line)',
                  borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  padding: '8px 10px',
                  maxHeight: 190,
                  overflow: 'auto',
                  fontFamily: 'var(--mono)',
                  fontSize: 11,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                {inspectorTab === 'console' ? (
                  (snapshot.consoleEntries && snapshot.consoleEntries.length > 0
                    ? snapshot.consoleEntries
                    : snapshot.consoleErrors.map((e) => ({ level: 'error', text: e }))
                  ).length === 0 ? (
                    <span style={{ color: 'var(--ink-muted)' }}>Zero browser console entries captured.</span>
                  ) : (
                    (snapshot.consoleEntries && snapshot.consoleEntries.length > 0
                      ? snapshot.consoleEntries
                      : snapshot.consoleErrors.map((e) => ({ level: 'error', text: e }))
                    ).map((entry, idx) => (
                      <div
                        key={`c-${idx}`}
                        style={{
                          color: entry.level === 'error' ? 'var(--status-critical)' : entry.level === 'warning' ? 'var(--status-warning)' : 'var(--ink)',
                        }}
                      >
                        [{entry.level}] {entry.text}
                      </div>
                    ))
                  )
                ) : (snapshot.networkEntries && snapshot.networkEntries.length > 0 ? snapshot.networkEntries : []).length === 0 ? (
                  <span style={{ color: 'var(--ink-muted)' }}>Click or interact with Live Verify to capture Network requests.</span>
                ) : (
                  (snapshot.networkEntries ?? []).map((req, idx) => (
                    <div
                      key={`n-${idx}`}
                      style={{ color: req.failed ? 'var(--status-critical)' : 'var(--ink-muted)' }}
                    >
                      <strong style={{ color: req.failed ? 'var(--status-critical)' : 'var(--status-good)' }}>
                        {req.status}
                      </strong>{' '}
                      {req.method} {req.url}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        ) : blobUrl ? (
          <iframe
            src={blobUrl}
            title={`Preview ${snapshot?.url ?? activeProc.name}`}
            sandbox="allow-scripts allow-forms"
            style={{
              width: VIEWPORT_WIDTHS[viewport],
              maxWidth: '100%',
              flex: 1,
              minHeight: 480,
              border: viewport === 'full' ? 'none' : '1px solid var(--line)',
              borderRadius: viewport === 'full' ? 0 : 'var(--radius)',
              background: 'var(--surface)',
              display: 'block',
            }}
          />
        ) : (
          <div
            style={{
              margin: 'auto',
              maxWidth: 440,
              padding: 24,
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 13 }}>
              {activeProc.name} · {activeProc.preview_url || `port ${activeProc.port}`} ({activeProc.status})
            </strong>
            <span style={{ fontSize: 12, color: 'var(--ink-muted)', fontFamily: 'var(--mono)' }}>
              {activeProc.command}
            </span>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
              {!isRunning ? (
                <button type="button" className="tk-primary-cta" disabled={busy} onClick={() => onStartService(activeProc)}>
                  Start & Preview
                </button>
              ) : (
                <button type="button" className="tk-primary-cta" disabled={loading} onClick={() => triggerVerify()}>
                  Load Preview
                </button>
              )}
              <button type="button" className="tk-btn-secondary" onClick={onOpenProcessesDrawer}>
                Processes & Logs
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Full-Size Visual Snapshot Lightbox */}
      {lightboxSnap && lightboxSnap.image_data_url && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'color-mix(in srgb, var(--ink) 60%, transparent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxSnap(null);
          }}
        >
          <section
            aria-label="Full-size visual snapshot"
            style={{
              width: 'min(1180px, 95vw)',
              maxHeight: '92vh',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--line)',
              background: 'var(--surface)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 14px',
                borderBottom: '1px solid var(--line)',
                background: 'var(--raised)',
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong>{lightboxSnap.label}</strong>
                <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--ink-muted)' }}>
                  {lightboxSnap.viewport} ({lightboxSnap.width}×{lightboxSnap.height}) · HTTP {lightboxSnap.http_status ?? 200}
                </span>
              </div>
              <button type="button" className="tk-ghost tk-ghost-sm" onClick={() => setLightboxSnap(null)}>
                Close
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14, display: 'flex', justifyContent: 'center', background: 'var(--ground)' }}>
              <img
                src={lightboxSnap.image_data_url}
                alt={lightboxSnap.label}
                style={{ maxWidth: '100%', height: 'auto', border: '1px solid var(--line)', borderRadius: 'var(--radius)' }}
              />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
