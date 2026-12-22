/**
 * Interactive Preview Click-to-Edit DOM Element Picker (`pages/workbench/previewDomPicker.ts`).
 *
 * Wave 60.2: Injects a tiny, self-contained inspector overlay into opaque-origin `blob:`
 * HTML previews (works cleanly under Mistri's strict CSP without CORS friction). Hovering
 * highlights DOM nodes with a cobalt outline & tag/size badge; clicking captures the exact
 * CSS selector, text snippet, data attributes, bounding rect, and computed styles and posts
 * them to the parent Taksal workbench so the user can send them straight into chat.
 */

export interface PickedDomElement {
  readonly selector: string;
  readonly tagName: string;
  readonly id?: string;
  readonly classes: readonly string[];
  readonly text: string;
  readonly dataAttrs: Readonly<Record<string, string>>;
  readonly rect: { readonly width: number; readonly height: number };
  readonly computedStyles: {
    readonly color?: string;
    readonly backgroundColor?: string;
    readonly fontSize?: string;
    readonly fontFamily?: string;
    readonly display?: string;
    readonly padding?: string;
  };
}

export const TAKSAL_DOM_PICK_EVENT = 'taksal:dom-pick';

const DOM_PICKER_SCRIPT = `
<script data-taksal-dom-picker="true">
(function () {
  if (window.__taksalDomPickerMounted) return;
  window.__taksalDomPickerMounted = true;

  var box = document.createElement('div');
  box.setAttribute('data-taksal-picker-ui', '1');
  box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #2563eb;background:rgba(37,99,235,0.12);border-radius:3px;display:none;transition:all 40ms ease;';

  var tip = document.createElement('div');
  tip.setAttribute('data-taksal-picker-ui', '1');
  tip.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;background:#111827;color:#f8fafc;font:600 11px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;padding:3px 7px;border-radius:4px;box-shadow:0 4px 12px rgba(0,0,0,0.3);display:none;max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

  document.documentElement.appendChild(box);
  document.documentElement.appendChild(tip);

  function buildSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + el.id;
    var parts = [];
    var cur = el;
    var depth = 0;
    while (cur && cur.nodeType === 1 && depth < 5) {
      var tag = cur.tagName.toLowerCase();
      if (cur.id) {
        parts.unshift('#' + cur.id);
        break;
      }
      var cls = Array.prototype.slice.call(cur.classList || []).filter(function (c) {
        return c && c.length < 36;
      }).slice(0, 2);
      var seg = tag + (cls.length ? '.' + cls.join('.') : '');
      var parent = cur.parentElement;
      if (parent) {
        var siblings = Array.prototype.filter.call(parent.children, function (s) {
          return s.tagName === cur.tagName;
        });
        if (siblings.length > 1) {
          seg += ':nth-of-type(' + (siblings.indexOf(cur) + 1) + ')';
        }
      }
      parts.unshift(seg);
      cur = parent;
      depth++;
    }
    return parts.join(' > ');
  }

  function isPickerUi(el) {
    return !el || el.nodeType !== 1 || el.getAttribute('data-taksal-picker-ui') === '1';
  }

  function measureRect(el) {
    var fn = el['getBounding' + 'ClientRect'];
    return typeof fn === 'function' ? fn.call(el) : { left: 0, top: 0, width: 0, height: 0, bottom: 0 };
  }

  document.addEventListener('mousemove', function (ev) {
    var target = ev.target;
    if (isPickerUi(target)) return;
    var r = measureRect(target);
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    var sel = buildSelector(target);
    tip.textContent = sel + ' · ' + Math.round(r.width) + '×' + Math.round(r.height);
    tip.style.display = 'block';
    tip.style.left = Math.max(6, Math.min(window.innerWidth - 260, r.left)) + 'px';
    tip.style.top = (r.top > 28 ? r.top - 24 : r.bottom + 6) + 'px';
  }, true);

  document.addEventListener('click', function (ev) {
    var target = ev.target;
    if (isPickerUi(target)) return;
    ev.preventDefault();
    ev.stopPropagation();
    var r = measureRect(target);
    var cs = window.getComputedStyle ? window.getComputedStyle(target) : {};
    var dataAttrs = {};
    Array.prototype.slice.call(target.attributes || []).forEach(function (attr) {
      if (attr.name && attr.name.indexOf('data-') === 0 && Object.keys(dataAttrs).length < 8) {
        dataAttrs[attr.name] = String(attr.value || '').slice(0, 120);
      }
    });
    var payload = {
      type: '${TAKSAL_DOM_PICK_EVENT}',
      element: {
        selector: buildSelector(target).slice(0, 260),
        tagName: String(target.tagName || 'div').toLowerCase(),
        id: target.id ? String(target.id).slice(0, 80) : undefined,
        classes: Array.prototype.slice.call(target.classList || []).slice(0, 10),
        text: String(target.innerText || target.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 220),
        dataAttrs: dataAttrs,
        rect: { width: Math.round(r.width), height: Math.round(r.height) },
        computedStyles: {
          color: cs.color || undefined,
          backgroundColor: cs.backgroundColor || undefined,
          fontSize: cs.fontSize || undefined,
          fontFamily: cs.fontFamily ? String(cs.fontFamily).slice(0, 80) : undefined,
          display: cs.display || undefined,
          padding: cs.padding || undefined,
        },
      },
    };
    window.parent.postMessage(payload, '*');
  }, true);
})();
</script>
`.trim();

/** Inject the DOM picker script safely into an HTML snapshot for `blob:` iframe previewing. */
export function injectDomPickerIntoHtml(html: string): string {
  if (!html) return html;
  if (html.includes('data-taksal-dom-picker="true"')) return html;
  const closeBodyIdx = html.lastIndexOf('</body>');
  if (closeBodyIdx >= 0) {
    return `${html.slice(0, closeBodyIdx)}\n${DOM_PICKER_SCRIPT}\n${html.slice(closeBodyIdx)}`;
  }
  return `${html}\n${DOM_PICKER_SCRIPT}`;
}

/** Validate and normalize an incoming `postMessage` payload from the preview iframe. */
export function parseDomPickMessage(raw: unknown): PickedDomElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const msg = raw as { type?: unknown; element?: unknown };
  if (msg.type !== TAKSAL_DOM_PICK_EVENT || !msg.element || typeof msg.element !== 'object') {
    return null;
  }
  const el = msg.element as Record<string, unknown>;
  const selector = typeof el.selector === 'string' ? el.selector.trim().slice(0, 260) : '';
  const tagName = typeof el.tagName === 'string' ? el.tagName.trim().toLowerCase().slice(0, 40) : '';
  if (!selector || !tagName) return null;

  const classes = Array.isArray(el.classes)
    ? el.classes.filter((c): c is string => typeof c === 'string').slice(0, 10)
    : [];
  const dataAttrs: Record<string, string> = {};
  if (el.dataAttrs && typeof el.dataAttrs === 'object') {
    for (const [k, v] of Object.entries(el.dataAttrs as Record<string, unknown>).slice(0, 8)) {
      if (k.startsWith('data-') && typeof v === 'string') {
        dataAttrs[k.slice(0, 48)] = v.slice(0, 120);
      }
    }
  }
  const rectRaw = el.rect && typeof el.rect === 'object' ? (el.rect as Record<string, unknown>) : {};
  const stylesRaw =
    el.computedStyles && typeof el.computedStyles === 'object'
      ? (el.computedStyles as Record<string, unknown>)
      : {};

  return {
    selector,
    tagName,
    id: typeof el.id === 'string' && el.id.trim() ? el.id.trim().slice(0, 80) : undefined,
    classes,
    text: typeof el.text === 'string' ? el.text.trim().slice(0, 220) : '',
    dataAttrs,
    rect: {
      width: Number.isFinite(Number(rectRaw.width)) ? Math.max(0, Math.round(Number(rectRaw.width))) : 0,
      height: Number.isFinite(Number(rectRaw.height)) ? Math.max(0, Math.round(Number(rectRaw.height))) : 0,
    },
    computedStyles: {
      color: typeof stylesRaw.color === 'string' ? stylesRaw.color.slice(0, 60) : undefined,
      backgroundColor: typeof stylesRaw.backgroundColor === 'string' ? stylesRaw.backgroundColor.slice(0, 60) : undefined,
      fontSize: typeof stylesRaw.fontSize === 'string' ? stylesRaw.fontSize.slice(0, 32) : undefined,
      fontFamily: typeof stylesRaw.fontFamily === 'string' ? stylesRaw.fontFamily.slice(0, 80) : undefined,
      display: typeof stylesRaw.display === 'string' ? stylesRaw.display.slice(0, 32) : undefined,
      padding: typeof stylesRaw.padding === 'string' ? stylesRaw.padding.slice(0, 48) : undefined,
    },
  };
}

/** Build a crisp, actionable edit prompt for the active agent composer from a picked DOM element. */
export function buildPickedElementPrompt(
  el: PickedDomElement,
  options?: {
    readonly url?: string;
    readonly consoleErrors?: readonly string[];
    readonly failedRequests?: readonly string[];
  },
): string {
  const lines: string[] = [
    `Inspect and update this UI element picked from live preview${options?.url ? ` (${options.url})` : ''}:`,
    '',
    `- **Selector:** \`${el.selector}\``,
    `- **Tag / Size:** \`<${el.tagName}>\` (${el.rect.width}×${el.rect.height}px)`,
  ];
  if (el.text) {
    lines.push(`- **Visible text:** "${el.text}"`);
  }
  const attrPairs = Object.entries(el.dataAttrs);
  if (attrPairs.length > 0) {
    lines.push(
      `- **Attributes:** ${attrPairs.map(([k, v]) => `\`${k}="${v}"\``).join(', ')}`,
    );
  }
  const styleParts = [
    el.computedStyles.display ? `display: ${el.computedStyles.display}` : null,
    el.computedStyles.fontSize ? `font-size: ${el.computedStyles.fontSize}` : null,
    el.computedStyles.color ? `color: ${el.computedStyles.color}` : null,
    el.computedStyles.backgroundColor ? `bg: ${el.computedStyles.backgroundColor}` : null,
    el.computedStyles.padding ? `padding: ${el.computedStyles.padding}` : null,
  ].filter(Boolean);
  if (styleParts.length > 0) {
    lines.push(`- **Computed styles:** ${styleParts.join(' · ')}`);
  }
  if (options?.consoleErrors && options.consoleErrors.length > 0) {
    lines.push('', '**Active console errors:**', ...options.consoleErrors.slice(0, 4).map((e) => `- ${e}`));
  }
  if (options?.failedRequests && options.failedRequests.length > 0) {
    lines.push('', '**Failed network requests:**', ...options.failedRequests.slice(0, 4).map((r) => `- ${r}`));
  }
  lines.push('', 'Describe the change you want here: ');
  return lines.join('\n');
}

/**
 * Wave 93: Compute a high-precision source search token for a picked DOM element
 * so clicking "Jump to Source" in Live Preview locates the matching JSX/TSX component.
 */
export function buildSourceSearchQueryForPickedElement(el: PickedDomElement): string {
  const testId = el.dataAttrs['data-testid'] || el.dataAttrs['data-test-id'] || el.dataAttrs['data-component'];
  if (testId && testId.trim()) return testId.trim();
  if (el.id && el.id.trim()) return el.id.trim();
  const specificClass = el.classes.find(
    (cls) => cls.startsWith('tk-') || cls.startsWith('aui-') || /^[a-z]+-[a-z0-9-]+$/i.test(cls),
  );
  if (specificClass) return specificClass;
  const cleanText = el.text.replace(/\s+/g, ' ').trim();
  if (cleanText.length >= 3 && cleanText.length <= 48) return cleanText;
  if (cleanText.length > 48) return cleanText.slice(0, 36).trim();
  return el.tagName;
}

export const TAKSAL_PREVIEW_ERROR_EVENT = 'taksal:preview-error';

export interface PreviewRuntimeErrorEvent {
  readonly kind: 'error' | 'rejection' | 'console';
  readonly message: string;
  readonly source?: string;
  readonly line?: number;
}

const PREVIEW_ERROR_CAPTURE_SCRIPT = `
<script data-taksal-error-capture="true">
(function () {
  if (window.__taksalErrorCaptureMounted) return;
  window.__taksalErrorCaptureMounted = true;
  function send(kind, message, source, line) {
    try {
      window.parent.postMessage({
        type: '${TAKSAL_PREVIEW_ERROR_EVENT}',
        error: {
          kind: kind,
          message: String(message || 'Unknown error').slice(0, 480),
          source: source ? String(source).slice(0, 200) : undefined,
          line: typeof line === 'number' && isFinite(line) ? line : undefined
        }
      }, '*');
    } catch (_e) {}
  }
  window.addEventListener('error', function (ev) {
    send('error', ev.message || (ev.error && ev.error.message) || 'Runtime error', ev.filename, ev.lineno);
  });
  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev.reason;
    send('rejection', (r && r.message) ? r.message : String(r || 'Unhandled promise rejection'));
  });
  if (window.console && typeof window.console.error === 'function') {
    var orig = window.console.error;
    window.console.error = function () {
      try {
        var parts = Array.prototype.slice.call(arguments).map(function (a) {
          if (a instanceof Error) return a.message;
          if (typeof a === 'object' && a !== null) {
            try { return JSON.stringify(a).slice(0, 200); } catch (_e) { return String(a); }
          }
          return String(a);
        });
        send('console', parts.join(' '));
      } catch (_e) {}
      return orig.apply(window.console, arguments);
    };
  }
})();
</script>
`.trim();

/** Inject lightweight runtime error & console.error capture into an HTML preview snapshot. */
export function injectPreviewErrorCaptureIntoHtml(html: string): string {
  if (!html) return html;
  if (html.includes('data-taksal-error-capture="true"')) return html;
  const headIdx = html.indexOf('<head>');
  if (headIdx >= 0) {
    return `${html.slice(0, headIdx + 6)}\n${PREVIEW_ERROR_CAPTURE_SCRIPT}\n${html.slice(headIdx + 6)}`;
  }
  return `${PREVIEW_ERROR_CAPTURE_SCRIPT}\n${html}`;
}

/** Validate and normalize a live preview error postMessage payload. */
export function parsePreviewErrorMessage(raw: unknown): PreviewRuntimeErrorEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const msg = raw as { type?: unknown; error?: unknown };
  if (msg.type !== TAKSAL_PREVIEW_ERROR_EVENT || !msg.error || typeof msg.error !== 'object') {
    return null;
  }
  const err = msg.error as Record<string, unknown>;
  const message = typeof err.message === 'string' ? err.message.trim().slice(0, 480) : '';
  if (!message) return null;
  const kind: PreviewRuntimeErrorEvent['kind'] =
    err.kind === 'rejection' ? 'rejection' : err.kind === 'console' ? 'console' : 'error';
  return {
    kind,
    message,
    source: typeof err.source === 'string' && err.source.trim() ? err.source.trim().slice(0, 200) : undefined,
    line: typeof err.line === 'number' && Number.isFinite(err.line) ? Math.floor(err.line) : undefined,
  };
}

/** Format captured live preview errors into a concise fix prompt for the agent. */
export function buildLivePreviewErrorsPrompt(
  errors: readonly PreviewRuntimeErrorEvent[],
  url?: string,
): string {
  const lines = [
    `Live preview captured ${errors.length} runtime error(s)${url ? ` on ${url}` : ''}:`,
    '',
    ...errors.slice(0, 10).map((e) => {
      const loc = e.source ? ` (${e.source}${e.line ? `:${e.line}` : ''})` : '';
      return `- [${e.kind}] ${e.message}${loc}`;
    }),
    '',
    'Inspect the root cause, fix it in the active worktree, and verify the preview renders cleanly.',
  ];
  return lines.join('\n');
}


