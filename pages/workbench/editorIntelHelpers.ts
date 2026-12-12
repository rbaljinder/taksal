/**
 * Pure Client Helpers for Real-Time Editor Intelligence & Live LSP Ergonomics (Wave 72).
 *
 * - Identifier extraction at offset or mouse click (`Cmd/Ctrl-Click` Go-to-Definition)
 * - Live diagnostic matching & inline `CodeAnnotation` merging for Pierre `CodeSurface`
 */
import type { CodeAnnotation } from '@mistriwork/agent-ui';
import type { DiagnosticItemView } from './DiagnosticsStrip.tsx';

const RESERVED_KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'delete',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'private',
  'protected',
  'public',
  'readonly',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'yield',
]);

const IDENT_CHAR = /[A-Za-z0-9_$]/;

/**
 * Extracts a code identifier surrounding `offset` inside `text`, returning null for keywords or short tokens.
 */
export function extractIdentifierAtOffset(text: string, offset: number): string | null {
  if (!text || offset < 0 || offset > text.length) return null;
  let start = offset;
  let end = offset;
  if (start === text.length || !IDENT_CHAR.test(text[start] ?? '')) {
    if (start > 0 && IDENT_CHAR.test(text[start - 1] ?? '')) {
      start -= 1;
      end = start + 1;
    } else {
      return null;
    }
  }
  while (start > 0 && IDENT_CHAR.test(text[start - 1] ?? '')) start -= 1;
  while (end < text.length && IDENT_CHAR.test(text[end] ?? '')) end += 1;
  const token = text.slice(start, end);
  if (token.length < 2 || /^[0-9]/.test(token) || RESERVED_KEYWORDS.has(token)) {
    return null;
  }
  return token;
}

/**
 * Extracts the clicked code identifier during `Cmd+Click` / `Ctrl+Click` inside a syntax-highlighted code surface.
 */
export function extractClickedIdentifierFromMouseEvent(ev: {
  readonly clientX: number;
  readonly clientY: number;
  readonly target: EventTarget | null;
}): string | null {
  if (typeof document !== 'undefined') {
    const doc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    if (typeof doc.caretPositionFromPoint === 'function') {
      const pos = doc.caretPositionFromPoint(ev.clientX, ev.clientY);
      if (pos?.offsetNode?.nodeType === Node.TEXT_NODE) {
        const found = extractIdentifierAtOffset(pos.offsetNode.textContent ?? '', pos.offset);
        if (found) return found;
      }
    } else if (typeof doc.caretRangeFromPoint === 'function') {
      const range = doc.caretRangeFromPoint(ev.clientX, ev.clientY);
      if (range?.startContainer?.nodeType === Node.TEXT_NODE) {
        const found = extractIdentifierAtOffset(range.startContainer.textContent ?? '', range.startOffset);
        if (found) return found;
      }
    }
  }
  const el = ev.target as HTMLElement | null;
  const rawText = el?.textContent?.trim() ?? '';
  if (rawText.length >= 2 && rawText.length <= 80 && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(rawText)) {
    return RESERVED_KEYWORDS.has(rawText) ? null : rawText;
  }
  return null;
}

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

/**
 * Filters workspace diagnostics down to those matching the currently opened editor file.
 */
export function filterDiagnosticsForFile(
  items: readonly DiagnosticItemView[],
  activeFilePath: string,
): readonly DiagnosticItemView[] {
  const target = normalizeRelPath(activeFilePath);
  if (!target) return [];
  return items.filter((item) => {
    const norm = normalizeRelPath(item.file);
    return norm === target || norm.endsWith(`/${target}`) || target.endsWith(`/${norm}`);
  });
}

/**
 * Merges live file diagnostics into Pierre `CodeSurface` line annotations alongside review comments.
 */
export function mergeDiagnosticsIntoAnnotations(
  comments: readonly CodeAnnotation[],
  diagnostics: readonly DiagnosticItemView[],
  activeFilePath: string,
): CodeAnnotation[] {
  const fileDiags = filterDiagnosticsForFile(diagnostics, activeFilePath);
  if (fileDiags.length === 0) return [...comments];
  const diagAnnotations: CodeAnnotation[] = fileDiags.slice(0, 30).map((d, idx) => {
    const tag =
      d.severity === 'error'
        ? `LSP Error${d.code ? ` · ${d.code}` : ''}`
        : `LSP Warn${d.code ? ` · ${d.code}` : ''}`;
    return {
      id: `lsp-diag-${idx}-${d.line}-${d.code ?? 'msg'}`,
      line: Math.max(1, d.line),
      body: `[${tag}] ${d.message}`,
    };
  });
  return [...diagAnnotations, ...comments];
}
