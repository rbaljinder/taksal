/**
 * Workspace Knowledge Base Docs Panel (`pages/workbench/KnowledgeBasePanel.tsx`).
 *
 * Wave 55.2 (Mistri 1.12.0 alignment): Upload/create repo-native `.md`, `.txt`, and `.pdf`
 * knowledge docs inside `.taksal/knowledge/`, search with verifiable numbered citations,
 * and pin any citation straight into the active coding session context.
 */
import { useState } from 'react';
import { TextArea, TextField } from '@mistriwork/mistri/ui';

export interface KnowledgeDocUiItem {
  readonly id: string;
  readonly filename: string;
  readonly ext: '.md' | '.txt' | '.pdf';
  readonly sizeBytes: number;
  readonly charsExtracted: number;
  readonly preview: string;
  readonly updatedAt: string;
}

export interface KnowledgeCitationUiItem {
  readonly index: number;
  readonly filename: string;
  readonly score: number;
  readonly excerpt: string;
  readonly citationTag: string;
  readonly matchMode?: 'hybrid' | 'lexical' | 'semantic';
  readonly similarity?: number;
}

export interface KnowledgeBasePanelProps {
  readonly docs: readonly KnowledgeDocUiItem[];
  readonly citations: readonly KnowledgeCitationUiItem[];
  readonly busy: boolean;
  readonly onSaveDoc: (input: { readonly filename: string; readonly textContent?: string; readonly base64Content?: string }) => void;
  readonly onRemoveDoc: (filename: string) => void;
  readonly onSearch: (query: string) => void;
  readonly onPinCitation: (citation: KnowledgeCitationUiItem) => void;
}

export function KnowledgeBasePanel({
  docs,
  citations,
  busy,
  onSaveDoc,
  onRemoveDoc,
  onSearch,
  onPinCitation,
}: KnowledgeBasePanelProps) {
  const [filename, setFilename] = useState('architecture-rfc.md');
  const [textContent, setTextContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        style={{
          border: '1px solid var(--line)',
          borderRadius: 'var(--radius)',
          background: 'var(--raised)',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 12 }}>Search Workspace Knowledge (`.taksal/knowledge/`)</strong>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            Hybrid Lexical + Float32 Vector RRF across <code>.md</code>, <code>.txt</code>, and <code>.pdf</code>
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <TextField
              label="Search knowledge docs"
              labelHidden
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder="Search specs, RFCs, or uploaded PDFs…"
            />
          </div>
          <button
            type="button"
            className="tk-btn-secondary"
            style={{ height: 30, fontSize: 11.5 }}
            disabled={busy || !searchQuery.trim()}
            onClick={() => onSearch(searchQuery.trim())}
          >
            Search Citations
          </button>
        </div>

        {citations.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            {citations.map((c) => (
              <div
                key={`${c.index}-${c.filename}`}
                style={{
                  border: '1px solid color-mix(in srgb, var(--accent) 30%, var(--line))',
                  borderRadius: 8,
                  background: 'var(--surface)',
                  padding: '8px 10px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <code style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 600 }}>{c.citationTag}</code>
                    {c.matchMode && (
                      <span className="tk-badge tk-num" style={{ fontFamily: 'var(--mono)', fontSize: 9.5 }}>
                        {c.matchMode}
                        {c.similarity != null && c.similarity > 0 ? ` · cos ${c.similarity.toFixed(2)}` : ''}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink)', marginTop: 3, lineHeight: 1.45 }}>{c.excerpt}</div>
                </div>
                <button
                  type="button"
                  className="tk-ghost tk-ghost-sm"
                  style={{ flexShrink: 0, color: 'var(--accent)', fontWeight: 600 }}
                  onClick={() => onPinCitation(c)}
                >
                  Pin Citation
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div
        style={{
          border: '1px solid var(--line)',
          borderRadius: 'var(--radius)',
          background: 'var(--raised)',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <strong style={{ fontSize: 12 }}>Add Markdown / Text Knowledge Doc</strong>
        <TextField
          label="Document filename (.md or .txt)"
          value={filename}
          onValueChange={setFilename}
          placeholder="architecture-rfc.md"
        />
        <TextArea
          label="Knowledge content"
          rows={3}
          value={textContent}
          onValueChange={setTextContent}
          placeholder="Paste architecture decisions, API contracts, or runbooks…"
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="tk-primary-cta"
            style={{ height: 28, fontSize: 11.5 }}
            disabled={busy || !filename.trim() || !textContent.trim()}
            onClick={() => {
              onSaveDoc({ filename: filename.trim(), textContent: textContent.trim() });
              setTextContent('');
            }}
          >
            Save to .taksal/knowledge/
          </button>
        </div>
      </div>

      {docs.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center', padding: '12px 6px' }}>
          No documents in <code>.taksal/knowledge/</code> yet. Add a spec or RFC above to cite across sessions.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {docs.map((doc) => (
            <div
              key={doc.id}
              style={{
                border: '1px solid var(--line)',
                borderRadius: 8,
                background: 'var(--surface)',
                padding: '8px 10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="tk-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                    {doc.ext.toUpperCase().slice(1)}
                  </span>
                  <strong style={{ fontSize: 12 }}>{doc.filename}</strong>
                  <span className="tk-num" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                    {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB · {doc.charsExtracted.toLocaleString()} chars
                  </span>
                </div>
                {doc.preview && (
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {doc.preview}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="tk-ghost tk-ghost-sm"
                style={{ color: 'var(--status-critical)', flexShrink: 0 }}
                disabled={busy}
                onClick={() => onRemoveDoc(doc.filename)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
