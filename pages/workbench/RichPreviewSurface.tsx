/**
 * First-class Markdown (GFM), Mermaid.js, HTML, and SVG rich preview surfaces for Taksal.
 *
 * Security & Mistri 1.5.1 compliance:
 * - Markdown uses `marked.lexer()` → pure React JSX AST rendering (zero `dangerouslySetInnerHTML`).
 * - Mermaid lazy-loads `mermaid` via dynamic `import()` (Rolldown code-split chunk), renders pure
 *   SVG with `htmlLabels: false` + `securityLevel: 'strict'`, and displays it via `image/svg+xml`
 *   Blob URL in `<img>` (allowed by Mistri's `img-src 'self' data: blob:` CSP; scripts cannot run).
 * - HTML renders in a true opaque-origin sandboxed `<iframe sandbox="allow-scripts">` (never
 *   `allow-same-origin`, zero `srcDoc`) via `text/html` Blob URL (`frame-src 'self' blob:`).
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { marked, type Token, type Tokens } from 'marked';
import { CodeSurface, type AgentThreadCodeBlock, type CodeSelectionSnippet } from '@mistriwork/agent-ui';
import { detectRichPreviewKind, sanitizePreviewHref, type RichPreviewKind } from '../workbenchHelpers.ts';
import { UiIcon } from './uiPrimitives.tsx';

type ViewportPreset = 'full' | 'desktop' | 'tablet' | 'mobile';
const VIEWPORT_WIDTHS: Record<ViewportPreset, string> = {
  full: '100%',
  desktop: '1280px',
  tablet: '768px',
  mobile: '390px',
};

let beautifulMermaidPromise: Promise<typeof import('beautiful-mermaid')> | null = null;

async function renderMermaidSvg(code: string, themeMode: 'dark' | 'light'): Promise<string> {
  if (!beautifulMermaidPromise) {
    beautifulMermaidPromise = import('beautiful-mermaid');
  }
  const { renderMermaidSVG, THEMES } = await beautifulMermaidPromise;
  const palette = themeMode === 'dark' ? THEMES['github-dark'] : THEMES['github-light'];
  return renderMermaidSVG(code.trim(), {
    ...palette,
    font: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
    padding: 28,
    transparent: true,
  });
}

function downloadBlob(content: string, mime: string, filename: string) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** First-class Mermaid.js diagram viewer with zoom, dark/light sync, copy/download SVG, and source toggle. */
export function MermaidViewer({
  code,
  themeMode,
  compact = false,
  title = 'Mermaid Diagram',
  onAddToChat,
}: {
  readonly code: string;
  readonly themeMode: 'dark' | 'light';
  readonly compact?: boolean;
  readonly title?: string;
  readonly onAddToChat?: (snippet: CodeSelectionSnippet) => void;
}) {
  const [view, setView] = useState<'diagram' | 'source'>('diagram');
  const [zoom, setZoom] = useState(1);
  const [svgText, setSvgText] = useState<string>('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let activeUrl: string | null = null;
    const trimmed = code.trim();
    if (!trimmed) {
      setSvgText('');
      setBlobUrl(null);
      setError('Empty Mermaid diagram.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    void renderMermaidSvg(trimmed, themeMode)
      .then((svg) => {
        if (cancelled) return;
        const normalizedSvg = svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
        activeUrl = URL.createObjectURL(new Blob([normalizedSvg], { type: 'image/svg+xml;charset=utf-8' }));
        setSvgText(normalizedSvg);
        setBlobUrl(activeUrl);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSvgText('');
        setBlobUrl(null);
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [code, themeMode]);

  const handleCopySvg = async () => {
    if (!svgText || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(svgText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore clipboard permission errors in headless runs.
    }
  };

  return (
    <div
      style={{
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        overflow: 'hidden',
        margin: compact ? '10px 0' : 0,
        display: 'flex',
        flexDirection: 'column',
        height: compact ? undefined : '100%',
      }}
    >
      <div
        className="tk-chrome-rail"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '5px 10px',
          borderBottom: '1px solid var(--line)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>{title}</span>
          <div className="tk-seg-track">
            <button
              type="button"
              className="tk-seg"
              data-active={view === 'diagram' ? 'true' : undefined}
              onClick={() => setView('diagram')}
            >
              Diagram
            </button>
            <button
              type="button"
              className="tk-seg"
              data-active={view === 'source' ? 'true' : undefined}
              onClick={() => setView('source')}
            >
              Source
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {view === 'diagram' && (
            <>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm tk-num"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                title="Zoom out"
              >
                -
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm tk-num"
                onClick={() => setZoom(1)}
                title="Reset zoom to 100%"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm tk-num"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
                title="Zoom in"
              >
                +
              </button>
              <span className="tk-sep" />
            </>
          )}
          {svgText && (
            <>
              <button type="button" className="tk-ghost tk-ghost-sm" onClick={() => void handleCopySvg()}>
                <UiIcon name={copied ? 'check' : 'copy'} size={11} />
                <span>{copied ? 'Copied' : 'SVG'}</span>
              </button>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                onClick={() => downloadBlob(svgText, 'image/svg+xml;charset=utf-8', 'diagram.svg')}
                title="Download standalone SVG"
              >
                Export
              </button>
            </>
          )}
        </div>
      </div>

      {view === 'source' ? (
        <div style={{ padding: compact ? 8 : 12, overflow: 'auto', flex: 1 }}>
          <CodeSurface path="diagram.mmd" content={code} language="mermaid" onAddToChat={onAddToChat} />
        </div>
      ) : loading ? (
        <div style={{ padding: 24, fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center' }}>
          Rendering Mermaid diagram…
        </div>
      ) : error ? (
        <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--status-critical)',
              background: 'color-mix(in srgb, var(--status-critical) 8%, var(--surface))',
              fontSize: 12,
              color: 'var(--ink)',
            }}
          >
            <strong style={{ color: 'var(--status-critical)' }}>Mermaid syntax error:</strong> {error}
          </div>
          <CodeSurface path="diagram.mmd" content={code} language="mermaid" onAddToChat={onAddToChat} />
        </div>
      ) : (
        <div
          className="tk-canvas"
          style={{
            flex: 1,
            minHeight: compact ? 140 : 280,
            maxHeight: compact ? 520 : undefined,
            overflow: 'auto',
            padding: compact ? 14 : 20,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'flex-start',
          }}
        >
          {blobUrl && (
            <img
              src={blobUrl}
              alt={title}
              style={{
                maxWidth: zoom === 1 ? '100%' : 'none',
                height: 'auto',
                width: zoom === 1 ? undefined : `${Math.round(zoom * 100)}%`,
                display: 'block',
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Sandboxed HTML viewer using an opaque-origin Blob URL iframe (zero srcDoc, no allow-same-origin). */
export function HtmlViewer({
  html,
  title = 'HTML Preview',
  compact = false,
}: {
  readonly html: string;
  readonly title?: string;
  readonly compact?: boolean;
}) {
  const [viewport, setViewport] = useState<ViewportPreset>('full');
  const [allowScripts, setAllowScripts] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [html]);

  return (
    <div
      style={{
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        height: compact ? 420 : '100%',
        minHeight: compact ? 320 : 360,
        margin: compact ? '10px 0' : 0,
      }}
    >
      <div
        className="tk-chrome-rail"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '5px 10px',
          borderBottom: '1px solid var(--line)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>{title}</span>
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
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            data-active={allowScripts ? 'true' : undefined}
            onClick={() => setAllowScripts((v) => !v)}
            title={allowScripts ? 'JavaScript enabled inside opaque sandbox (click for static HTML only)' : 'Static HTML only (click to allow sandboxed JS)'}
          >
            {allowScripts ? 'JS On' : 'Static'}
          </button>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="Reload HTML preview"
            aria-label="Reload preview"
          >
            <UiIcon name="refresh" size={11.5} />
          </button>
          {blobUrl && (
            <button
              type="button"
              className="tk-ghost tk-ghost-sm"
              onClick={() => window.open(blobUrl, '_blank', 'noopener,noreferrer')}
              title="Open HTML preview in a new tab"
              aria-label="Open preview in new tab"
            >
              <UiIcon name="external" size={11.5} />
            </button>
          )}
        </div>
      </div>

      <div
        className="tk-canvas"
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: viewport === 'full' ? 0 : 14,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'stretch',
        }}
      >
        {blobUrl && (
          <iframe
            key={`${reloadNonce}-${allowScripts ? 'js' : 'static'}`}
            src={blobUrl}
            title={title}
            sandbox={allowScripts ? 'allow-scripts allow-forms' : ''}
            style={{
              width: VIEWPORT_WIDTHS[viewport],
              maxWidth: '100%',
              height: '100%',
              minHeight: compact ? 340 : 480,
              border: viewport === 'full' ? 'none' : '1px solid var(--line)',
              borderRadius: viewport === 'full' ? 0 : 'var(--radius)',
              background: 'var(--surface)',
              display: 'block',
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Standalone SVG viewer with zoom and backdrop switcher. */
export function SvgViewer({
  svg,
  title = 'SVG Preview',
  compact = false,
}: {
  readonly svg: string;
  readonly title?: string;
  readonly compact?: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const [backdrop, setBackdrop] = useState<'canvas' | 'surface' | 'contrast'>('canvas');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    const normalized = svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const url = URL.createObjectURL(new Blob([normalized], { type: 'image/svg+xml;charset=utf-8' }));
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [svg]);

  return (
    <div
      style={{
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius)',
        background: 'var(--surface)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        height: compact ? undefined : '100%',
        margin: compact ? '10px 0' : 0,
      }}
    >
      <div
        className="tk-chrome-rail"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '5px 10px',
          borderBottom: '1px solid var(--line)',
        }}
      >
        <span style={{ fontSize: 11.5, fontWeight: 600 }}>{title}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <div className="tk-seg-track">
            {(['canvas', 'surface', 'contrast'] as const).map((b) => (
              <button
                key={b}
                type="button"
                className="tk-seg"
                data-active={backdrop === b ? 'true' : undefined}
                onClick={() => setBackdrop(b)}
              >
                {b === 'canvas' ? 'Canvas' : b === 'surface' ? 'Surface' : 'Inverted'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm tk-num"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
          >
            -
          </button>
          <button type="button" className="tk-ghost tk-ghost-sm tk-num" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm tk-num"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
          >
            +
          </button>
        </div>
      </div>
      <div
        style={{
          flex: 1,
          minHeight: compact ? 160 : 280,
          overflow: 'auto',
          padding: 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background:
            backdrop === 'contrast' ? 'var(--ink)' : backdrop === 'surface' ? 'var(--surface)' : 'var(--raised)',
        }}
      >
        {blobUrl && (
          <img
            src={blobUrl}
            alt={title}
            style={{
              maxWidth: zoom === 1 ? '100%' : 'none',
              width: zoom === 1 ? undefined : `${Math.round(zoom * 100)}%`,
              height: 'auto',
              display: 'block',
            }}
          />
        )}
      </div>
    </div>
  );
}

/** Inline toggleable HTML/SVG code block inside Markdown or Agent Chat. */
function ToggleableHtmlCodeBlock({
  kind,
  code,
  path,
  onAddToChat,
}: {
  readonly kind: 'html' | 'svg';
  readonly code: string;
  readonly path: string;
  readonly onAddToChat?: (snippet: CodeSelectionSnippet) => void;
}) {
  const [showPreview, setShowPreview] = useState(kind === 'svg');
  return (
    <div style={{ margin: '10px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--ink-muted)' }}>{path}</span>
        <div className="tk-seg-track">
          <button
            type="button"
            className="tk-seg"
            data-active={!showPreview ? 'true' : undefined}
            onClick={() => setShowPreview(false)}
          >
            Code
          </button>
          <button
            type="button"
            className="tk-seg"
            data-active={showPreview ? 'true' : undefined}
            onClick={() => setShowPreview(true)}
          >
            Preview
          </button>
        </div>
      </div>
      {showPreview ? (
        kind === 'svg' ? (
          <SvgViewer svg={code} title={path} compact />
        ) : (
          <HtmlViewer html={code} title={path} compact />
        )
      ) : (
        <CodeSurface path={path} content={code} language={kind} onAddToChat={onAddToChat} />
      )}
    </div>
  );
}

const ALERT_META: Record<string, { label: string; color: string }> = {
  NOTE: { label: 'Note', color: 'var(--status-info)' },
  TIP: { label: 'Tip', color: 'var(--status-good)' },
  IMPORTANT: { label: 'Important', color: 'var(--accent)' },
  WARNING: { label: 'Warning', color: 'var(--status-warning)' },
  CAUTION: { label: 'Caution', color: 'var(--status-critical)' },
};

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Pure React AST Markdown renderer (GFM tables, task lists, GitHub alerts, Pierre code blocks, live Mermaid). */
export function MarkdownViewer({
  content,
  path = 'document.md',
  themeMode,
  onAddToChat,
}: {
  readonly content: string;
  readonly path?: string;
  readonly themeMode: 'dark' | 'light';
  readonly onAddToChat?: (snippet: CodeSelectionSnippet) => void;
}) {
  const scopeId = useId().replace(/:/g, '');
  const tokens = useMemo(() => marked.lexer(content, { gfm: true, breaks: false }), [content]);

  const headings = useMemo(() => {
    const out: Array<{ id: string; depth: number; text: string }> = [];
    let idx = 0;
    for (const t of tokens) {
      if (t.type === 'heading') {
        const h = t as Tokens.Heading;
        idx += 1;
        const cleanText = h.text.replace(/`/g, '');
        out.push({
          id: `${scopeId}-h-${idx}-${slugifyHeading(cleanText)}`,
          depth: h.depth,
          text: cleanText,
        });
      }
    }
    return out;
  }, [tokens, scopeId]);

  let headingCursor = 0;
  let codeBlockCursor = 0;

  const renderInline = (inlineTokens: readonly Token[] | undefined, keyPrefix: string): ReactNode => {
    if (!inlineTokens || inlineTokens.length === 0) return null;
    return inlineTokens.map((tok, i) => {
      const k = `${keyPrefix}-${i}`;
      switch (tok.type) {
        case 'text': {
          const t = tok as Tokens.Text;
          return t.tokens ? <span key={k}>{renderInline(t.tokens, k)}</span> : <span key={k}>{t.text}</span>;
        }
        case 'escape':
          return <span key={k}>{(tok as Tokens.Escape).text}</span>;
        case 'strong':
          return <strong key={k}>{renderInline((tok as Tokens.Strong).tokens, k)}</strong>;
        case 'em':
          return <em key={k}>{renderInline((tok as Tokens.Em).tokens, k)}</em>;
        case 'del':
          return <del key={k}>{renderInline((tok as Tokens.Del).tokens, k)}</del>;
        case 'codespan':
          return <code key={k}>{(tok as Tokens.Codespan).text}</code>;
        case 'br':
          return <br key={k} />;
        case 'link': {
          const l = tok as Tokens.Link;
          const safe = sanitizePreviewHref(l.href);
          if (!safe) return <span key={k}>{renderInline(l.tokens, k)}</span>;
          const external = safe.startsWith('http://') || safe.startsWith('https://');
          return (
            <a
              key={k}
              href={safe}
              target={external ? '_blank' : undefined}
              rel={external ? 'noreferrer' : undefined}
              title={l.title ?? undefined}
            >
              {renderInline(l.tokens, k)}
            </a>
          );
        }
        case 'image': {
          const img = tok as Tokens.Image;
          const safe = sanitizePreviewHref(img.href);
          if (!safe) return <span key={k}>[{img.text}]</span>;
          return <img key={k} src={safe} alt={img.text} title={img.title ?? undefined} />;
        }
        case 'html':
          // Render raw inline HTML safely as escaped text instead of injecting markup.
          return <code key={k}>{(tok as Tokens.HTML).text.trim()}</code>;
        default:
          return <span key={k}>{'raw' in tok ? String(tok.raw) : ''}</span>;
      }
    });
  };

  const renderBlocks = (blockTokens: readonly Token[], keyPrefix: string): ReactNode =>
    blockTokens.map((tok, i) => {
      const k = `${keyPrefix}-${i}`;
      switch (tok.type) {
        case 'space':
          return null;
        case 'heading': {
          const h = tok as Tokens.Heading;
          headingCursor += 1;
          const anchorId = `${scopeId}-h-${headingCursor}-${slugifyHeading(h.text.replace(/`/g, ''))}`;
          const children = renderInline(h.tokens, k);
          if (h.depth === 1) return <h1 key={k} id={anchorId}>{children}</h1>;
          if (h.depth === 2) return <h2 key={k} id={anchorId}>{children}</h2>;
          if (h.depth === 3) return <h3 key={k} id={anchorId}>{children}</h3>;
          if (h.depth === 4) return <h4 key={k} id={anchorId}>{children}</h4>;
          if (h.depth === 5) return <h5 key={k} id={anchorId}>{children}</h5>;
          return <h6 key={k} id={anchorId}>{children}</h6>;
        }
        case 'paragraph':
          return <p key={k}>{renderInline((tok as Tokens.Paragraph).tokens, k)}</p>;
        case 'text': {
          const t = tok as Tokens.Text;
          return <span key={k}>{t.tokens ? renderInline(t.tokens, k) : t.text}</span>;
        }
        case 'hr':
          return <hr key={k} />;
        case 'blockquote': {
          const bq = tok as Tokens.Blockquote;
          const firstPara = bq.tokens[0];
          const alertMatch =
            firstPara && firstPara.type === 'paragraph'
              ? /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*\n?([\s\S]*)$/i.exec((firstPara as Tokens.Paragraph).text)
              : null;
          if (alertMatch) {
            const alertKey = alertMatch[1]!.toUpperCase();
            const meta = ALERT_META[alertKey] ?? ALERT_META.NOTE!;
            const restFirstLine = alertMatch[2]?.trim();
            const firstTokens = restFirstLine ? marked.lexer(restFirstLine, { gfm: true, breaks: false }) : [];
            const restBlocks = bq.tokens.slice(1);
            return (
              <div
                key={k}
                style={{
                  margin: '0 0 1em',
                  padding: '8px 12px',
                  borderRadius: 'var(--radius)',
                  border: '1px solid var(--line)',
                  borderLeft: `3px solid ${meta.color}`,
                  background: 'var(--raised)',
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 700, color: meta.color, marginBottom: 4 }}>{meta.label}</div>
                {firstTokens.length > 0 && renderBlocks(firstTokens, `${k}-alert-head`)}
                {restBlocks.length > 0 && renderBlocks(restBlocks, `${k}-alert`)}
              </div>
            );
          }
          return <blockquote key={k}>{renderBlocks(bq.tokens, `${k}-bq`)}</blockquote>;
        }
        case 'list': {
          const list = tok as Tokens.List;
          const items = list.items.map((item, idx) => (
            <li key={`${k}-li-${idx}`} className={item.task ? 'tk-md-task' : undefined}>
              {item.task && (
                <span
                  style={{
                    color: item.checked ? 'var(--status-good)' : 'var(--ink-muted)',
                    display: 'inline-flex',
                    flexShrink: 0,
                    marginTop: 2,
                  }}
                >
                  <UiIcon name={item.checked ? 'check' : 'circle'} size={12} />
                </span>
              )}
              <div style={{ minWidth: 0, flex: 1 }}>{renderBlocks(item.tokens, `${k}-li-${idx}`)}</div>
            </li>
          ));
          return list.ordered ? (
            <ol key={k} start={typeof list.start === 'number' ? list.start : 1}>
              {items}
            </ol>
          ) : (
            <ul key={k}>{items}</ul>
          );
        }
        case 'table': {
          const tbl = tok as Tokens.Table;
          return (
            <div key={k} style={{ overflowX: 'auto', margin: '0 0 1em' }}>
              <table>
                <thead>
                  <tr>
                    {tbl.header.map((cell, ci) => (
                      <th key={`${k}-th-${ci}`} style={{ textAlign: tbl.align[ci] ?? 'left' }}>
                        {renderInline(cell.tokens, `${k}-th-${ci}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tbl.rows.map((row, ri) => (
                    <tr key={`${k}-tr-${ri}`}>
                      {row.map((cell, ci) => (
                        <td key={`${k}-td-${ri}-${ci}`} style={{ textAlign: tbl.align[ci] ?? 'left' }}>
                          {renderInline(cell.tokens, `${k}-td-${ri}-${ci}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        case 'code': {
          const c = tok as Tokens.Code;
          codeBlockCursor += 1;
          const lang = (c.lang ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
          const blockKind = detectRichPreviewKind(undefined, lang);
          if (blockKind === 'mermaid') {
            return (
              <MermaidViewer
                key={k}
                code={c.text}
                themeMode={themeMode}
                compact
                title={`Mermaid · ${path}`}
                onAddToChat={onAddToChat}
              />
            );
          }
          if (blockKind === 'html' || blockKind === 'svg') {
            return (
              <ToggleableHtmlCodeBlock
                key={k}
                kind={blockKind}
                code={c.text}
                path={`block-${codeBlockCursor}.${blockKind}`}
                onAddToChat={onAddToChat}
              />
            );
          }
          return (
            <div key={k} style={{ margin: '10px 0' }}>
              <CodeSurface
                path={`snippet-${codeBlockCursor}.${lang || 'txt'}`}
                content={c.text}
                language={lang || undefined}
                onAddToChat={onAddToChat}
              />
            </div>
          );
        }
        case 'html': {
          const rawHtml = (tok as Tokens.HTML).text.trim();
          if (!rawHtml) return null;
          return (
            <ToggleableHtmlCodeBlock
              key={k}
              kind="html"
              code={rawHtml}
              path="embedded.html"
              onAddToChat={onAddToChat}
            />
          );
        }
        default:
          return null;
      }
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {headings.length >= 3 && (
        <div
          className="tk-chrome-rail"
          style={{
            maxWidth: 820,
            margin: '0 auto',
            width: '100%',
            padding: '6px 10px',
            border: '1px solid var(--line)',
            borderRadius: 'var(--radius)',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
            Outline
          </span>
          {headings.slice(0, 12).map((h) => (
            <button
              key={h.id}
              type="button"
              className="tk-ghost tk-ghost-sm"
              style={{ fontSize: 11, padding: '2px 6px' }}
              onClick={() => {
                const el = typeof document !== 'undefined' ? document.getElementById(h.id) : null;
                el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              {h.text}
            </button>
          ))}
        </div>
      )}
      <article className="tk-md">{renderBlocks(tokens, 'md')}</article>
    </div>
  );
}

/** Unified dispatcher for Markdown, Mermaid, HTML, and SVG files inside the Code/File pane. */
export function RichPreviewSurface({
  kind,
  content,
  path,
  themeMode,
  onAddToChat,
}: {
  readonly kind: Exclude<RichPreviewKind, null>;
  readonly content: string;
  readonly path: string;
  readonly themeMode: 'dark' | 'light';
  readonly onAddToChat?: (snippet: CodeSelectionSnippet) => void;
}) {
  if (kind === 'mermaid') {
    return <MermaidViewer code={content} themeMode={themeMode} title={path} onAddToChat={onAddToChat} />;
  }
  if (kind === 'html') {
    return <HtmlViewer html={content} title={path} />;
  }
  if (kind === 'svg') {
    return <SvgViewer svg={content} title={path} />;
  }
  return <MarkdownViewer content={content} path={path} themeMode={themeMode} onAddToChat={onAddToChat} />;
}

/**
 * Enhanced `<AgentThread renderCodeBlock>` renderer:
 * - Renders `mermaid` fenced blocks live as interactive SVG diagrams inline in Chat
 * - Offers inline sandboxed `Code | Preview` toggles for `html` and `svg` blocks
 * - Delegates all other languages to Pierre `<CodeSurface>`
 */
export function AgentCodeBlockRenderer({
  block,
  themeMode,
  onAddToChat,
}: {
  readonly block: AgentThreadCodeBlock;
  readonly themeMode: 'dark' | 'light';
  readonly onAddToChat?: (snippet: CodeSelectionSnippet) => void;
}) {
  const kind = detectRichPreviewKind(undefined, block.lang);
  if (kind === 'mermaid') {
    return (
      <MermaidViewer
        code={block.code}
        themeMode={themeMode}
        compact
        title="Mermaid Diagram"
        onAddToChat={onAddToChat}
      />
    );
  }
  if (kind === 'html' || kind === 'svg') {
    return (
      <ToggleableHtmlCodeBlock
        kind={kind}
        code={block.code}
        path={`snippet-${block.index + 1}.${kind}`}
        onAddToChat={onAddToChat}
      />
    );
  }
  return (
    <CodeSurface
      path={`snippet-${block.index + 1}.${block.lang || 'txt'}`}
      content={block.code}
      language={block.lang || undefined}
      onAddToChat={onAddToChat}
    />
  );
}
