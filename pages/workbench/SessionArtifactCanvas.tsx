/**
 * CSP-Safe Versioned Session Artifact Canvas (`pages/workbench/SessionArtifactCanvas.tsx`).
 *
 * Wave 126 (Mistri 1.26.0):
 * - Implements the exact `@mistriwork/agent-ui/artifacts` `AgentArtifact` contract
 *   (`html`, `svg`, `markdown`, `table`, `chart`, `code`) with version switching,
 *   Preview/Source toggle, Copy, and Download.
 * - Uses `@mistriwork/mistri/charts` (`BarChart`, `LineChart`) directly so Mistri's
 *   page-component validator accepts charts cleanly, and renders HTML/SVG via `blob:`
 *   URLs (`frame-src 'self' blob:` / `img-src 'self' data: blob:`) with zero `srcDoc`.
 */
import { useEffect, useMemo, useState } from 'react';
import type { AgentArtifact } from '@mistriwork/agent-ui/artifacts';
import { BarChart, LineChart } from '@mistriwork/mistri/charts';
import { Select } from '@mistriwork/mistri/page';

function defaultFilename(artifact: AgentArtifact): string {
  if (artifact.filename) return artifact.filename;
  const base =
    artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'artifact';
  const ext: Record<AgentArtifact['kind'], string> = {
    html: 'html',
    svg: 'svg',
    markdown: 'md',
    table: 'csv',
    chart: 'json',
    code: artifact.language || 'txt',
  };
  return `${base}.${ext[artifact.kind]}`;
}

function mimeTypeFor(kind: AgentArtifact['kind']): string {
  switch (kind) {
    case 'html':
      return 'text/html;charset=utf-8';
    case 'svg':
      return 'image/svg+xml;charset=utf-8';
    case 'markdown':
      return 'text/markdown;charset=utf-8';
    case 'table':
      return 'text/csv;charset=utf-8';
    case 'chart':
      return 'application/json;charset=utf-8';
    default:
      return 'text/plain;charset=utf-8';
  }
}

export interface SessionArtifactCanvasProps {
  readonly artifact: AgentArtifact;
  readonly activeVersionId?: string;
  readonly onVersionChange?: (versionId: string) => void;
  readonly onClose?: () => void;
}

export function SessionArtifactCanvas({
  artifact,
  activeVersionId,
  onVersionChange,
  onClose,
}: SessionArtifactCanvasProps) {
  const versions = artifact.versions ?? [];
  const [internalVersionId, setInternalVersionId] = useState(versions[versions.length - 1]?.id);
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const [copied, setCopied] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  const selectedVersionId = activeVersionId ?? internalVersionId;
  const activeVersion = versions.find((v) => v.id === selectedVersionId) ?? versions[versions.length - 1];
  const content = activeVersion?.content ?? artifact.content;
  const tableData = activeVersion?.table ?? artifact.table ?? null;
  const chartData = activeVersion?.chart ?? artifact.chart ?? null;

  useEffect(() => {
    if (artifact.kind !== 'html' && artifact.kind !== 'svg') {
      setBlobUrl(null);
      return;
    }
    const normalized =
      artifact.kind === 'svg' && !content.includes('xmlns=')
        ? content.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
        : content;
    const url = URL.createObjectURL(new Blob([normalized], { type: mimeTypeFor(artifact.kind) }));
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [artifact.kind, content]);

  const markdownLines = useMemo(() => content.split(/\r?\n/), [content]);

  const handleCopy = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(content).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => undefined,
    );
  };

  const handleDownload = () => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return;
    const href = URL.createObjectURL(new Blob([content], { type: mimeTypeFor(artifact.kind) }));
    const link = document.createElement('a');
    link.href = href;
    link.download = defaultFilename(artifact);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };

  return (
    <section
      className="aui-artifact-viewer"
      aria-label={`Artifact: ${artifact.title}`}
      data-artifact-kind={artifact.kind}
      style={{
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
      }}
    >
      <header
        className="aui-artifact-head"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--raised)',
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <strong style={{ fontSize: 13, color: 'var(--ink)' }}>{artifact.title}</strong>
          <span className="tk-badge" style={{ fontSize: 10, fontFamily: 'var(--mono)', textTransform: 'uppercase' }}>
            {artifact.kind}
          </span>
          {versions.length > 1 && (
            <div style={{ minWidth: 74 }}>
              <Select
                label="Artifact version"
                labelHidden
                value={activeVersion?.id ?? ''}
                options={versions.map((ver, idx) => ({
                  value: ver.id,
                  label: ver.label ?? `v${idx + 1}`,
                }))}
                onValueChange={(id) => {
                  setInternalVersionId(id);
                  onVersionChange?.(id);
                }}
              />
            </div>
          )}
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {artifact.kind !== 'code' && (
            <div className="tk-seg-track">
              <button
                type="button"
                className="tk-seg"
                data-active={mode === 'preview' ? 'true' : undefined}
                onClick={() => setMode('preview')}
              >
                Preview
              </button>
              <button
                type="button"
                className="tk-seg"
                data-active={mode === 'source' ? 'true' : undefined}
                onClick={() => setMode('source')}
              >
                Source
              </button>
            </div>
          )}
          <button type="button" className="tk-ghost tk-ghost-sm" onClick={handleCopy}>
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="tk-ghost tk-ghost-sm" onClick={handleDownload}>
            Download
          </button>
          {onClose && (
            <button type="button" className="tk-ghost tk-ghost-sm" onClick={onClose} aria-label="Close artifact">
              Close
            </button>
          )}
        </div>
      </header>

      <div className="aui-artifact-body" style={{ padding: 12, overflow: 'auto', flex: 1, minHeight: 0 }}>
        {mode === 'source' || artifact.kind === 'code' ? (
          <pre
            className="kit-agent-code"
            data-lang={artifact.language ?? artifact.kind}
            style={{ margin: 0, overflowX: 'auto', fontSize: 12, fontFamily: 'var(--mono)' }}
          >
            <code>{content}</code>
          </pre>
        ) : artifact.kind === 'html' && blobUrl ? (
          <iframe
            title={artifact.title}
            sandbox="allow-scripts"
            src={blobUrl}
            style={{
              width: '100%',
              minHeight: 360,
              height: '100%',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              background: 'var(--surface)',
            }}
          />
        ) : artifact.kind === 'svg' && blobUrl ? (
          <div style={{ display: 'grid', placeItems: 'center', minHeight: 260, padding: 16 }}>
            <img src={blobUrl} alt={artifact.title} style={{ maxWidth: '100%', height: 'auto' }} />
          </div>
        ) : artifact.kind === 'table' && tableData ? (
          <div className="kit-agent-msg-table-wrap" style={{ overflowX: 'auto' }}>
            <table className="kit-agent-msg-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr>
                  {tableData.columns.map((col, idx) => (
                    <th key={idx} style={{ textAlign: 'left', padding: '6px 10px', borderBottom: '1px solid var(--line)' }}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableData.rows.map((row, rIdx) => (
                  <tr key={rIdx} style={{ borderBottom: '1px solid var(--line)' }}>
                    {tableData.columns.map((_, cIdx) => (
                      <td key={cIdx} style={{ padding: '6px 10px', fontFamily: 'var(--mono)' }}>
                        {String(row[cIdx] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : artifact.kind === 'chart' && chartData ? (
          <div style={{ minHeight: 260, padding: '8px 4px' }}>
            {chartData.chartType === 'line' ? (
              <LineChart
                data={chartData.data}
                xKey={chartData.xKey}
                series={chartData.series}
                ariaLabel={artifact.title}
              />
            ) : (
              <BarChart
                data={chartData.data}
                xKey={chartData.xKey}
                series={chartData.series}
                ariaLabel={artifact.title}
              />
            )}
          </div>
        ) : (
          <div className="tk-md" style={{ fontSize: 13, lineHeight: 1.6 }}>
            {markdownLines.map((line, i) => {
              const t = line.trim();
              if (!t) return <div key={i} style={{ height: 6 }} />;
              if (t.startsWith('### ')) return <h3 key={i}>{t.slice(4)}</h3>;
              if (t.startsWith('## ')) return <h2 key={i}>{t.slice(3)}</h2>;
              if (t.startsWith('# ')) return <h1 key={i}>{t.slice(2)}</h1>;
              return <p key={i}>{line}</p>;
            })}
          </div>
        )}
      </div>
    </section>
  );
}
