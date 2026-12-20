/**
 * Workbench CSS System — Warm Porcelain Light & Obsidian Dark tokens + layout rules.
 * Extracted from uiPrimitives.tsx (Wave 43.4 structural runway).
 */
export const TAKSAL_CSS = `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
    width: 100% !important;
    height: 100% !important;
  }
  .tk-shell {
    --tk-ease-out: cubic-bezier(0.23, 1, 0.32, 1);
    --tk-ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
    --tk-chrome-bg: color-mix(in srgb, var(--raised) 52%, var(--surface));
    --tk-canvas-bg: color-mix(in srgb, var(--raised) 28%, var(--surface));
    --z-sticky: 4;
    --z-floating: 12;
    --z-drawer: 50;
    --z-popover: 70;
    --z-dialog: 80;
    --z-toast: 95;
    --tk-bar-height: 46px;
    --tk-step: 0px;
    box-sizing: border-box;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;
    font-optical-sizing: auto;
    font-kerning: normal;
    font-feature-settings: "cv02", "cv03", "cv04", "cv11";
  }
  .tk-shell[data-theme="dark"] {
    --bg: #0b0c0e;
    --ground: #0b0c0e;
    --surface: #101114;
    --raised: #17191e;
    --line: rgba(255, 255, 255, 0.075);
    --line-strong: rgba(255, 255, 255, 0.14);
    --ink: #f3f4f6;
    --ink-muted: #8f95a3;
    --accent: #e5e7eb;
    --tk-action: #f3f4f6;
    --tk-cta-bg: #f3f4f6;
    --tk-cta-ink: #0e1013;
    --status-good: #4ade80;
    --status-warning: #fbbf24;
    --status-critical: #f87171;
    --status-info: #93c5fd;
    --tk-chrome-bg: #0b0c0e;
    --tk-canvas-bg: #101114;
    --tk-sidebar-bg: #0b0c0e;
    --tk-diff-bar-bg: #13151a;
    --tk-chip-bg: #181b22;
    --tk-composer-bg: #15171c;
    --tk-hunk-accept-bg: #16a34a;
    --tk-hunk-accept-ink: #ffffff;
    --tk-approve-bg: #f3f4f6;
    --tk-approve-ink: #0e1013;
    --tk-send-bg: #f3f4f6;
    --tk-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.34);
    --tk-shadow-md: 0 14px 40px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.06);
    --tk-shadow-lg: 0 24px 56px rgba(0, 0, 0, 0.56);
  }
  .tk-shell[data-theme="dark"][data-tk-accent="warm"] {
    --bg: #141210;
    --ground: #141210;
    --surface: #1a1815;
    --raised: #24201c;
    --tk-chrome-bg: #141210;
    --tk-canvas-bg: #1a1815;
    --tk-sidebar-bg: #141210;
    --tk-composer-bg: #221f1b;
    --accent: #d97757;
    --tk-action: #d97757;
    --tk-cta-bg: #d97757;
    --tk-cta-ink: #1a1411;
  }
  .tk-shell[data-theme="dark"][data-tk-accent="cobalt"] { --accent: #528bff; --tk-action: #295ecc; --tk-cta-bg: #3b82f6; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="dark"][data-tk-accent="emerald"] { --accent: #3fb950; --tk-action: #1f7a4c; --tk-cta-bg: #2ea043; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="dark"][data-tk-accent="amber"] { --accent: #e3a008; --tk-action: #9a6012; --tk-cta-bg: #d97706; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="dark"][data-tk-accent="rose"] { --accent: #f43f5e; --tk-action: #be294e; --tk-cta-bg: #e11d48; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="dark"][data-tk-accent="graphite"] { --accent: #94a3b8; --tk-action: #475569; --tk-cta-bg: #e2e8f0; --tk-cta-ink: #0f172a; }
  .tk-shell[data-theme="light"] {
    --bg: #f7f7f6;
    --ground: #f7f7f6;
    --surface: #ffffff;
    --raised: #f1f1ef;
    --line: rgba(17, 17, 16, 0.08);
    --line-strong: rgba(17, 17, 16, 0.14);
    --ink: #111110;
    --ink-muted: #61615c;
    --accent: #141413;
    --tk-action: #141413;
    --tk-cta-bg: #141413;
    --tk-cta-ink: #ffffff;
    --status-good: #15803d;
    --status-warning: #b45309;
    --status-critical: #b91c1c;
    --status-info: #1d4ed8;
    --tk-chrome-bg: #f7f7f6;
    --tk-canvas-bg: #ffffff;
    --tk-sidebar-bg: #f7f7f6;
    --tk-diff-bar-bg: #fafaf9;
    --tk-chip-bg: #f1f1ef;
    --tk-composer-bg: #ffffff;
    --tk-hunk-accept-bg: #15803d;
    --tk-hunk-accept-ink: #ffffff;
    --tk-approve-bg: #141413;
    --tk-approve-ink: #ffffff;
    --tk-send-bg: #141413;
    --tk-shadow-sm: 0 1px 2px rgba(17, 17, 16, 0.04);
    --tk-shadow-md: 0 10px 30px rgba(17, 17, 16, 0.07), 0 1px 2px rgba(17, 17, 16, 0.04);
    --tk-shadow-lg: 0 22px 52px rgba(17, 17, 16, 0.12);
  }
  .tk-shell[data-theme="light"][data-tk-accent="warm"] {
    --bg: #f6f3ec;
    --ground: #f6f3ec;
    --surface: #fdfcf9;
    --raised: #efeae0;
    --tk-chrome-bg: #f6f3ec;
    --tk-canvas-bg: #fdfcf9;
    --tk-sidebar-bg: #f6f3ec;
    --tk-chip-bg: #efeae0;
    --accent: #b85432;
    --tk-action: #b85432;
    --tk-cta-bg: #b85432;
    --tk-cta-ink: #fffdf9;
  }
  .tk-shell[data-theme="light"][data-tk-accent="cobalt"] { --accent: #245494; --tk-action: #1f4d94; --tk-cta-bg: #1f4d94; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="light"][data-tk-accent="emerald"] { --accent: #15803d; --tk-action: #166534; --tk-cta-bg: #15803d; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="light"][data-tk-accent="amber"] { --accent: #b45309; --tk-action: #92400e; --tk-cta-bg: #b45309; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="light"][data-tk-accent="rose"] { --accent: #be123c; --tk-action: #9f1239; --tk-cta-bg: #be123c; --tk-cta-ink: #ffffff; }
  .tk-shell[data-theme="light"][data-tk-accent="graphite"] { --accent: #334155; --tk-action: #1e293b; --tk-cta-bg: #1e293b; --tk-cta-ink: #ffffff; }
  .tk-shell *, .tk-shell *::before, .tk-shell *::after {
    box-sizing: border-box;
  }
  .tk-shell select,
  .tk-shell button[aria-haspopup="listbox"] {
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tk-shell button[aria-haspopup="listbox"] > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .tk-modal-card select,
  .tk-modal-card button[aria-haspopup="listbox"] {
    min-height: 30px;
    font-size: 12px;
  }
  .tk-modal-card [data-slot="field-box"] {
    min-height: 30px !important;
    border-radius: 6px !important;
  }
  .tk-modal-card [data-slot="field-head"] {
    font-size: 11px !important;
    font-weight: 500 !important;
  }
  .tk-toolbar-select [data-slot="field"],
  .tk-sidebar-search [data-slot="field"],
  .tk-compact-field [data-slot="field"] {
    gap: 0 !important;
    margin: 0 !important;
  }
  .tk-toolbar-select [data-slot="field-head"],
  .tk-toolbar-select [data-slot="field-reserve"],
  .tk-sidebar-search [data-slot="field-head"],
  .tk-sidebar-search [data-slot="field-reserve"],
  .tk-compact-field [data-slot="field-head"],
  .tk-compact-field [data-slot="field-reserve"] {
    display: none !important;
  }
  .tk-toolbar-select [data-slot="field-box"],
  .tk-toolbar-select button[aria-haspopup="listbox"],
  .tk-toolbar-select select {
    height: 27px !important;
    min-height: 27px !important;
    padding: 0 9px !important;
    font-size: 11.5px !important;
    font-weight: 500 !important;
    border-radius: 8px !important;
  }
  .tk-sidebar-search [data-slot="field-box"] {
    height: 29px !important;
    min-height: 29px !important;
    border-radius: 8px !important;
    border: 1px solid transparent !important;
    background: color-mix(in srgb, var(--ink) 4.5%, transparent) !important;
    box-shadow: none !important;
    transition: background 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out);
  }
  .tk-compact-field [data-slot="field-box"] {
    height: 26px !important;
    min-height: 26px !important;
    border-radius: 7px !important;
    border: 1px solid transparent !important;
    background: color-mix(in srgb, var(--ink) 4.5%, transparent) !important;
    box-shadow: none !important;
    transition: background 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out);
  }
  .tk-sidebar-search [data-slot="field-box"]:focus-within,
  .tk-compact-field [data-slot="field-box"]:focus-within {
    background: var(--surface) !important;
    border-color: var(--line-strong) !important;
  }
  .tk-sidebar-search [data-slot="input"],
  .tk-sidebar-search input {
    height: 27px !important;
    min-height: 27px !important;
    padding: 0 9px !important;
    font-size: 12px !important;
    line-height: 1 !important;
    background: transparent !important;
  }
  .tk-compact-field [data-slot="input"],
  .tk-compact-field input {
    height: 24px !important;
    min-height: 24px !important;
    padding: 0 8px !important;
    font-size: 11.5px !important;
    line-height: 1 !important;
    background: transparent !important;
  }
  .tk-shell [data-slot="field-reserve"]:empty {
    display: none !important;
    min-height: 0 !important;
  }
  .tk-page-frame {
    width: 100%;
    max-width: 1560px;
    margin-inline: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .tk-metric-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 4px 0 10px;
    border-bottom: 1px solid var(--line);
  }
  .tk-metric-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--raised);
    font-size: 11.5px;
    line-height: 1.3;
    color: var(--ink-muted);
  }
  .tk-metric-pill strong {
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
    font-weight: 650;
    color: var(--ink);
    font-size: 12px;
  }
  .tk-kpi-card {
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--raised);
    padding: 7px 12px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .tk-kpi-label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--ink-muted);
    line-height: 1.3;
  }
  .tk-kpi-value {
    font-size: 17px;
    font-weight: 650;
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.025em;
    line-height: 1.2;
  }
  .tk-kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border-radius: 5px;
    border: none;
    background: var(--raised);
    color: var(--ink-muted);
    font-family: var(--mono);
    font-size: 10.5px;
    font-weight: 500;
    line-height: 1;
  }
  .tk-num {
    font-variant-numeric: tabular-nums;
  }
  .tk-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: var(--tk-chip-bg);
    color: var(--ink-muted);
    font-size: 10.5px;
    font-weight: 500;
    line-height: 1.35;
    white-space: nowrap;
  }
  .tk-chrome-rail {
    background: var(--tk-chrome-bg);
  }
  .tk-canvas {
    background: var(--tk-canvas-bg);
  }
  .tk-chevron {
    transition: transform 150ms var(--tk-ease-out);
  }
  .tk-chevron[data-open="true"] {
    transform: rotate(90deg);
  }
  .tk-ghost {
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-muted);
    border-radius: 7px;
    height: 26px;
    padding: 0 8px;
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-ghost[data-active="true"] {
    background: var(--raised);
    color: var(--ink);
    font-weight: 600;
  }
  .tk-ghost:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-ghost:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-ghost-sm {
    height: 24px;
    padding: 0 7px;
    font-size: 11px;
    border-radius: 6px;
    gap: 4px;
  }
  .tk-ghost-xs {
    height: 22px;
    padding: 0 6px;
    font-size: 10.5px;
    border-radius: 6px;
    gap: 3px;
  }
  .tk-btn-secondary {
    height: 27px;
    padding: 0 10px;
    border-radius: 7px;
    border: 1px solid transparent;
    background: var(--raised);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-btn-secondary:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-btn-secondary:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-seg-track {
    display: inline-flex;
    align-items: center;
    height: 27px;
    padding: 2.5px;
    gap: 1px;
    background: var(--raised);
    border: none;
    border-radius: 8px;
  }
  .tk-seg {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    border-radius: 6px;
    height: 22px;
    padding: 0 8px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-seg[data-active="true"] {
    background: var(--surface);
    color: var(--ink);
    font-weight: 600;
    box-shadow: var(--tk-shadow-sm);
  }
  .tk-seg:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-sep {
    width: 1px;
    height: 13px;
    background: var(--line);
    flex-shrink: 0;
    margin: 0 3px;
  }
  .tk-primary-cta {
    background: var(--tk-cta-bg, var(--accent));
    color: var(--tk-cta-ink, #ffffff);
    border: 1px solid transparent;
    border-radius: 8px;
    height: 27px;
    padding: 0 12px;
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: -0.008em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    box-shadow: var(--tk-shadow-sm);
    transition: opacity 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-primary-cta:active:not(:disabled) {
    transform: scale(0.97);
  }
  .tk-primary-cta:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .tk-subtle-accent-btn {
    background: var(--raised);
    color: var(--ink);
    border: 1px solid transparent;
    border-radius: 999px;
    height: 26px;
    padding: 0 11px;
    font-size: 11.5px;
    font-weight: 550;
    letter-spacing: -0.008em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out);
  }
  .tk-subtle-accent-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 10%, var(--raised));
  }
  .tk-subtle-accent-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-chat-subtabs {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .tk-chat-subtab {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    height: 24px;
    padding: 0 8px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: -0.008em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    white-space: nowrap;
    transition: background 130ms var(--tk-ease-out), color 130ms var(--tk-ease-out);
  }
  .tk-chat-subtab:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--raised) 70%, transparent);
  }
  .tk-chat-subtab[data-active="true"] {
    color: var(--ink);
    font-weight: 600;
    background: var(--raised);
  }
  .tk-underline-tabs {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }
  .tk-underline-tab {
    position: relative;
    border: none;
    background: transparent;
    color: var(--ink-muted);
    font-size: 12px;
    font-weight: 500;
    letter-spacing: -0.01em;
    padding: 10px 0 9px;
    cursor: pointer;
    white-space: nowrap;
    transition: color 130ms var(--tk-ease-out);
  }
  .tk-underline-tab:hover {
    color: var(--ink);
  }
  .tk-underline-tab[data-active="true"] {
    color: var(--ink);
    font-weight: 600;
  }
  .tk-underline-tab[data-active="true"]::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 2px;
    background: var(--ink);
    border-radius: 2px 2px 0 0;
  }
  .tk-session-row {
    position: relative;
    border-radius: 7px;
    transition: background 140ms var(--tk-ease-out), box-shadow 140ms var(--tk-ease-out);
  }
  .tk-session-row[data-selected="true"] {
    background: var(--surface);
    box-shadow: var(--tk-shadow-sm);
  }
  [data-theme="dark"] .tk-session-row[data-selected="true"] {
    background: var(--raised);
    box-shadow: none;
  }
  .tk-row-actions {
    position:absolute; right:6px; background:var(--surface); border-radius:5px; pointer-events:none;
    opacity: 0;
    transition: opacity 140ms var(--tk-ease-out);
  }
  .tk-session-row:hover .tk-row-actions, .tk-session-row:focus-within .tk-row-actions {
    pointer-events:auto;
    opacity: 1;
  }
  .tk-file-row {
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    transition: background 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-file-row[data-active="true"] {
    background: var(--surface);
    border-color: var(--line);
  }
  .tk-file-row:active {
    transform: scale(0.985);
  }
  .tk-file-stats {
    opacity: 0.72;
    transition: opacity 140ms var(--tk-ease-out);
  }
  .tk-file-row[data-active="true"] .tk-file-stats {
    opacity: 1;
  }
  .tk-tree-group-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    width: 100%;
    padding: 5px 6px;
    border: none;
    background: transparent;
    color: var(--ink-muted);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    border-radius: var(--radius);
    transition: color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out);
  }
  .tk-tree-branch {
    margin-left: 12px;
    padding-left: 2px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .tk-tree-caret {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    width: 16px;
    height: 16px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    border-radius: var(--radius);
    transition: color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out);
  }
  .tk-composer-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }
  .tk-composer-meta select,
  .tk-composer-meta button {
    font-size: 11px;
  }
  .tk-resizer-v {
    width: 5px;
    flex-shrink: 0;
    cursor: col-resize;
    position: relative;
    background: transparent;
    user-select: none;
    touch-action: none;
  }
  .tk-resizer-v::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 2px;
    width: 1px;
    background: var(--line);
    transform: scaleX(1);
    transform-origin: center;
    transition: background 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-resizer-v[data-dragging="true"]::after {
    background: var(--accent);
    transform: scaleX(2);
  }
  .tk-resizer-h {
    height: 5px;
    flex-shrink: 0;
    cursor: row-resize;
    position: relative;
    background: transparent;
    user-select: none;
    touch-action: none;
  }
  .tk-resizer-h::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 2px;
    height: 1px;
    background: var(--line);
    transform: scaleY(1);
    transform-origin: center;
    transition: background 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-resizer-h[data-dragging="true"]::after {
    background: var(--accent);
    transform: scaleY(2);
  }
  .tk-pane-btn {
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-muted);
    border-radius: 8px;
    height: 27px;
    padding: 0 7px;
    font-size: 11.5px;
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-pane-btn[data-active="true"] {
    background: var(--raised);
    color: var(--ink);
    border-color: transparent;
  }
  .tk-pane-btn:active {
    transform: scale(0.97);
  }
  .tk-rail-btn {
    width: 32px;
    height: 32px;
    padding: 0;
    border-radius: var(--radius);
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-muted);
    font-size: 10.5px;
    font-weight: 600;
    font-family: var(--mono);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    position: relative;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out), border-color 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-rail-btn[data-selected="true"] {
    background: var(--surface);
    color: var(--ink);
    border-color: var(--accent);
  }
  .tk-rail-btn:active {
    transform: scale(0.95);
  }
  .tk-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius);
    flex-shrink: 0;
  }
  .tk-toast {
    opacity: 1;
    transform: translateY(0);
    transition: opacity 180ms var(--tk-ease-out), transform 180ms var(--tk-ease-out);
  }
  .tk-approval-banner {
    opacity: 1;
    transform: translateY(0);
    transition: opacity 180ms var(--tk-ease-out), transform 180ms var(--tk-ease-out);
  }
  .tk-modal-backdrop {
    opacity: 1;
    transition: opacity 180ms var(--tk-ease-out);
  }
  .tk-modal-card {
    opacity: 1;
    transform: scale(1) translateY(0);
    transition: opacity 200ms var(--tk-ease-out), transform 200ms var(--tk-ease-out);
  }
  @starting-style {
    .tk-toast {
      opacity: 0;
      transform: translateY(-6px);
    }
    .tk-approval-banner {
      opacity: 0;
      transform: translateY(4px);
    }
    .tk-modal-backdrop {
      opacity: 0;
    }
    .tk-modal-card {
      opacity: 0;
      transform: scale(0.96) translateY(6px);
    }
  }
  .tk-shell button:focus-visible,
  .tk-shell a:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  @media (hover: hover) and (pointer: fine) {
    .tk-ghost:hover:not(:disabled) {
      background: var(--raised);
      color: var(--ink);
    }
    .tk-btn-secondary:hover:not(:disabled) {
      background: var(--raised);
    }
    .tk-seg:hover:not([data-active="true"]) {
      color: var(--ink);
    }
    .tk-primary-cta:hover:not(:disabled) {
      filter: brightness(1.08);
    }
    .tk-session-row:hover {
      background: color-mix(in srgb, var(--surface) 75%, transparent);
    }
    .tk-session-row:hover .tk-row-actions {
      opacity: 1;
    }
    .tk-file-row:hover {
      background: color-mix(in srgb, var(--surface) 75%, transparent);
    }
    .tk-file-row:hover .tk-file-stats {
      opacity: 1;
    }
    .tk-tree-group-btn:hover {
      color: var(--ink);
      background: color-mix(in srgb, var(--surface) 55%, transparent);
    }
    .tk-tree-caret:hover {
      color: var(--ink);
      background: var(--raised);
    }
    .tk-resizer-v:hover::after {
      background: var(--accent);
      transform: scaleX(2);
    }
    .tk-resizer-h:hover::after {
      background: var(--accent);
      transform: scaleY(2);
    }
    .tk-pane-btn:hover {
      background: var(--surface);
      color: var(--ink);
    }
    .tk-rail-btn:hover {
      background: var(--surface);
      color: var(--ink);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tk-chevron,
    .tk-ghost,
    .tk-btn-secondary,
    .tk-seg,
    .tk-primary-cta,
    .tk-file-row,
    .tk-pane-btn,
    .tk-rail-btn,
    .tk-toast,
    .tk-approval-banner,
    .tk-modal-card {
      transition: opacity 140ms ease, background 140ms ease, color 140ms ease;
    }
    .tk-ghost:active:not(:disabled),
    .tk-btn-secondary:active:not(:disabled),
    .tk-seg:active:not(:disabled),
    .tk-primary-cta:active:not(:disabled),
    .tk-file-row:active,
    .tk-pane-btn:active,
    .tk-rail-btn:active {
      transform: none;
    }
  }
  .tk-thread-scroll {
    flex: 1 1 0%;
    min-height: 0;
    padding: 14px 18px 12px;
  }
  /* Editorial, high-signal thread hierarchy (zero redundant chrome, quiet inline reasoning, clean prose) */
  .tk-thread-scroll .kit-agent-msg {
    border: none;
    background: transparent;
    padding: 8px 2px 14px;
    border-radius: 0;
    box-shadow: none;
    gap: 6px;
    border-bottom: 1px solid color-mix(in srgb, var(--line) 42%, transparent);
  }
  .tk-thread-scroll .kit-agent-msg:last-child {
    border-bottom: none;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="user"] {
    background: color-mix(in srgb, var(--accent) 6%, var(--raised));
    border: 1px solid color-mix(in srgb, var(--accent) 14%, var(--line));
    border-radius: 10px;
    padding: 9px 13px;
    margin: 2px 0 4px;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="user"] .kit-agent-msg-head {
    display: none;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="steer"] {
    background: color-mix(in srgb, var(--accent) 5%, var(--raised));
    border: 1px solid color-mix(in srgb, var(--accent) 18%, var(--line));
    border-radius: 10px;
    padding: 8px 13px;
    margin: 2px 0 4px;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="steer"] .kit-agent-msg-head {
    margin-bottom: 0;
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--accent);
  }
  .tk-thread-scroll .kit-agent-msg[data-role="steer"] .kit-agent-msg-role {
    color: var(--accent);
    font-weight: 600;
  }
  .tk-thread-scroll .kit-agent-msg[data-role="system"] {
    background: color-mix(in srgb, var(--raised) 50%, transparent);
    border: 1px dashed color-mix(in srgb, var(--line) 80%, transparent);
    border-radius: 7px;
    padding: 5px 10px;
    font-size: 11px;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-msg-head {
    margin-bottom: 1px;
    font-size: 11px;
    gap: 6px;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-msg[data-role="assistant"] .kit-agent-msg-role {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-muted);
    letter-spacing: 0.01em;
  }
  .tk-thread-scroll .kit-agent-msg-head span:not(:first-child) {
    font-size: 10.5px;
    font-family: var(--mono);
    background: transparent !important;
    border: none !important;
    padding: 0 !important;
    color: var(--ink-muted);
    opacity: 0.72;
  }
  /* Whisper-quiet collapsed reasoning disclosure (zero border box until expanded) */
  .tk-thread-scroll .kit-agent-reasoning {
    border: none !important;
    background: transparent !important;
    padding: 0 !important;
    margin: 0 !important;
    border-radius: 0 !important;
    font-size: 11px;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-reasoning > summary {
    list-style: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 500;
    color: var(--ink-muted);
    opacity: 0.72;
    transition: opacity 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-thread-scroll .kit-agent-reasoning > summary::-webkit-details-marker {
    display: none;
  }
  .tk-thread-scroll .kit-agent-reasoning > summary::before {
    content: '▸';
    font-size: 10px;
    line-height: 1;
    transition: transform 140ms var(--tk-ease-out);
  }
  .tk-thread-scroll .kit-agent-reasoning[open] > summary::before {
    transform: rotate(90deg);
  }
  .tk-thread-scroll .kit-agent-reasoning > summary:hover {
    opacity: 1;
    color: var(--ink);
  }
  .tk-thread-scroll .kit-agent-reasoning[open] {
    border-left: 2px solid var(--line) !important;
    padding: 2px 0 2px 10px !important;
    margin: 2px 0 4px !important;
  }
  .tk-thread-scroll .kit-agent-reasoning-body {
    margin: 5px 0 0;
    font-size: 11px;
    line-height: 1.5;
    color: var(--ink-muted);
  }
  .tk-thread-scroll .kit-agent-msg-body {
    line-height: 1.6;
    font-size: 13px;
    letter-spacing: -0.006em;
    gap: 7px;
  }
  .tk-thread-scroll .kit-agent-msg-body strong {
    font-weight: 600;
    color: var(--ink);
  }
  .tk-thread-scroll .kit-agent-msg-list {
    gap: 4px;
    padding-inline-start: 1.15rem;
  }
  .tk-thread-scroll .kit-agent-msg-body code:not(pre code) {
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--raised) 82%, transparent);
    border: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
  }
  .tk-thread-scroll .kit-agent-msg-body code[data-file-ref="true"] {
    cursor: pointer;
    color: var(--accent);
    border-color: color-mix(in srgb, var(--accent) 28%, var(--line));
    transition: background 120ms var(--tk-ease-out), border-color 120ms var(--tk-ease-out);
  }
  .tk-thread-scroll .kit-agent-msg-body code[data-file-ref="true"]:hover {
    background: color-mix(in srgb, var(--accent) 12%, var(--raised));
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .tk-thread-scroll .kit-agent-tools,
  .tk-thread-scroll .kit-agent-msg-tools {
    gap: 5px;
    margin-top: 4px;
  }
  .tk-thread-scroll .kit-agent-tool {
    padding: 2px 7px !important;
    font-size: 11px !important;
    border-radius: 6px !important;
    background: transparent !important;
    border-color: color-mix(in srgb, var(--line) 70%, transparent) !important;
  }
  .tk-thread-scroll .kit-agent-tool-chip,
  .tk-thread-scroll [data-slot="tool-call"] {
    font-size: 11px !important;
    padding: 2px 7px !important;
    border-radius: 6px !important;
    border-color: color-mix(in srgb, var(--line) 75%, transparent) !important;
  }
  [data-theme="light"] .tk-thread-scroll .kit-agent-msg[data-role="user"],
  [data-theme="light"] .tk-thread-scroll .kit-agent-msg[data-role="steer"] {
    background: color-mix(in srgb, var(--accent) 7%, var(--surface));
    border-color: color-mix(in srgb, var(--accent) 22%, var(--line));
  }
  [data-theme="light"] .tk-thread-scroll .kit-agent-tool-chip,
  [data-theme="light"] .tk-thread-scroll [data-slot="tool-call"] {
    background: color-mix(in srgb, var(--raised) 85%, var(--surface)) !important;
    border-color: color-mix(in srgb, var(--line) 95%, transparent) !important;
  }
  [data-theme="light"] .tk-needs-help-pill {
    background: color-mix(in srgb, var(--status-warning) 16%, var(--surface));
    border-color: color-mix(in srgb, var(--status-warning) 55%, var(--line));
  }
  /* Unified flagship floating Composer + Fused Approval Dock (Wave 107 Mockup Parity) */
  .tk-composer-shell {
    padding: 8px 20px 16px;
    background: var(--surface);
    flex-shrink: 0;
    position: relative;
  }
  .tk-composer-dock-unit {
    border: 1px solid var(--line-strong);
    border-radius: 16px;
    background: var(--tk-composer-bg);
    box-shadow: var(--tk-shadow-md);
    overflow: hidden;
    transition: border-color 150ms var(--tk-ease-out), box-shadow 150ms var(--tk-ease-out), background 150ms var(--tk-ease-out);
  }
  .tk-composer-dock-unit:focus-within {
    border-color: color-mix(in srgb, var(--ink) 28%, var(--line-strong));
    box-shadow: var(--tk-shadow-md), 0 0 0 3px color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .tk-approval-fused {
    margin: 0 !important;
    border: none !important;
    border-bottom: 1px solid color-mix(in srgb, var(--status-warning) 24%, var(--line)) !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    background: color-mix(in srgb, var(--status-warning) 11%, var(--surface)) !important;
    padding: 10px 14px !important;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  [data-theme="light"] .tk-approval-fused {
    background: #fef7e6 !important;
    border-bottom-color: rgba(180, 83, 9, 0.16) !important;
  }
  .tk-composer-card {
    border: none;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    padding: 10px 14px 9px;
  }
  .tk-composer-card:focus-within {
    border-color: transparent;
    box-shadow: none;
  }
  .tk-composer-card .kit-agent-composer {
    padding: 0 !important;
    gap: 6px !important;
  }
  .tk-composer-card .kit-agent-composer textarea {
    border: none !important;
    background: transparent !important;
    box-shadow: none !important;
    padding: 4px 2px !important;
    min-height: 44px !important;
    max-height: 148px !important;
    font-size: 13.5px !important;
    line-height: 1.52 !important;
    letter-spacing: -0.008em !important;
    resize: none !important;
  }
  .tk-composer-card .kit-agent-composer textarea:focus {
    outline: none !important;
    box-shadow: none !important;
  }
  .tk-composer-card .kit-agent-composer-foot {
    padding-top: 7px;
    border-top: 1px solid var(--line);
    gap: 6px;
  }
  /* Wave 110: Mistri 1.20.3 <AgentDagView> & <PatchReviewBar> Monochrome Precision harmony */
  .tk-shell .aui-dag,
  .tk-shell .aui-patch-review {
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    padding: 12px 14px;
    gap: 10px;
  }
  .tk-shell .aui-dag-node,
  .tk-shell .aui-patch-review-hunk {
    border-radius: 8px;
    background: var(--raised);
    border-color: var(--line);
    transition: border-color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out);
  }
  .tk-shell .aui-dag-node[data-selected="true"] {
    border-color: var(--ink);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 18%, transparent);
  }
  .tk-shell .aui-dag-layer-label {
    font-family: var(--mono);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--ink-muted);
  }
  .tk-shell .aui-patch-review {
    margin: 8px 14px 10px;
    box-shadow: var(--tk-shadow-sm);
  }
  .tk-shell .aui-patch-review-hunk-info code {
    font-family: var(--mono);
    font-size: 11px;
  }
  .tk-composer-card .kit-agent-composer-slots {
    flex: 1;
    min-width: 0;
    gap: 3px;
  }
  .tk-composer-card .kit-agent-composer-slots button[aria-haspopup="listbox"],
  .tk-composer-card .kit-agent-composer-slots select {
    min-height: 25px !important;
    height: 25px !important;
    padding: 0 8px !important;
    font-size: 11.5px !important;
    font-weight: 500 !important;
    border-radius: 999px !important;
    border-color: transparent !important;
    background: transparent !important;
    color: var(--ink-muted) !important;
  }
  .tk-composer-card .kit-agent-composer-slots button[aria-haspopup="listbox"]:hover,
  .tk-composer-card .kit-agent-composer-slots select:hover {
    background: var(--raised) !important;
    color: var(--ink) !important;
  }
  .tk-composer-card .kit-agent-composer-foot > button[type="submit"],
  .tk-composer-card [data-slot="button"] {
    min-height: 27px !important;
    height: 27px !important;
    padding: 0 12px !important;
    font-size: 11.5px !important;
    font-weight: 600 !important;
    border-radius: 999px !important;
    background: var(--tk-cta-bg, var(--accent)) !important;
    color: var(--tk-cta-ink, #ffffff) !important;
    border-color: transparent !important;
  }
  .tk-composer-card .kit-agent-composer-foot > button[type="submit"]:disabled {
    background: var(--raised) !important;
    color: var(--ink-muted) !important;
    border: 1px solid transparent !important;
    opacity: 0.72 !important;
  }
  .tk-welcome-chip {
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    border-radius: 9px;
    padding: 9px 12px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: border-color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-welcome-chip:hover {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
    background: var(--raised);
  }
  .tk-start-scroll { flex:1; min-height:0; overflow:auto; display:flex; flex-direction:column; padding:18px 16px; container-type:inline-size; }
  .tk-start { margin:auto 0; font-size:14px; color:var(--ink); overflow-wrap:anywhere; }
  .tk-start-head, .tk-start-git, .tk-start-agent, .tk-start-footer { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
  .tk-start-head > svg, .tk-starters svg { color:var(--accent); flex-shrink:0; }
  .tk-start-head > div { flex:1; }
  .tk-start h2 { margin:3px 0 0; letter-spacing:-.035em; font-size:clamp(21px,4cqi,31px); line-height:1.12; font-weight:620; }
  .tk-start-label { color:var(--ink-muted); font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:.09em; }
  .tk-start code { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font:12px var(--mono); }
  .tk-start-head + .tk-start-agent { margin-top:18px; }
  .tk-start-git { margin:14px 0 18px; gap:6px 10px; font-size:13px; color:var(--ink-muted); }
  .tk-start-git code { color:var(--ink); background:var(--raised); border:1px solid var(--line); border-radius:6px; padding:4px 8px; }
  .tk-start-git button:first-of-type:not(:last-of-type) { color:var(--accent); }
  .tk-start-counts { flex-basis:100%; font-size:12px; font-variant-numeric:tabular-nums; }
  .tk-start-agent { border:1px solid color-mix(in srgb,var(--accent) 25%,var(--line)); border-radius:12px; padding:16px; background:linear-gradient(110deg,color-mix(in srgb,var(--accent) 8%,var(--surface)),var(--surface)); margin-bottom:26px; }
  .tk-start-agent .tk-dot { background:var(--status-warning); }
  .tk-start-agent[data-ready=true] .tk-dot { background:var(--status-good); }
  .tk-agent-status { padding:14px; border-radius:9px; font-size:13px; border:1px solid var(--line); background:var(--raised); }
  .tk-agent-status[data-ready=true] { border-color:color-mix(in srgb,var(--status-good) 40%,var(--line)); }
  .tk-agent-status p { margin:4px 0 0; color:var(--ink-muted); line-height:1.5; }
  .tk-agent-choices { display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; }
  .tk-agent-content { min-height:0; overflow:auto; display:grid; grid-template-columns:minmax(0,1fr); gap:14px; }
  .tk-agent-content button { min-height:30px; }
  .tk-destination.tk-seg-track { height:34px; flex-shrink:0; padding:3px; }
  .tk-destination .tk-seg { flex:1; height:100%; font-size:12px; }
  .tk-folder-group { display:grid; grid-template-columns:minmax(0,1fr); gap:2px; }
  .tk-task-activity { flex-shrink:0; max-height:min(14vh,104px); overflow:auto; padding:2px 8px 4px; display:flex; flex-direction:column; gap:1px; }
  .tk-task-activity button { display:flex; width:100%; align-items:center;
    text-align:left; gap:6px; padding:4px 7px; border:0; border-radius:7px; background:none; color:var(--ink); cursor:pointer; transition: background 120ms var(--tk-ease-out); }
  .tk-task-activity button:hover, .tk-task-activity button:focus-visible { background:var(--raised); }
  .tk-task-activity span { display:inline-flex; align-items:center; gap:5px; font-size:10px; font-weight:600; color:var(--accent); letter-spacing:-0.005em; flex-shrink:0; }
  .tk-task-activity span::before { content:''; width:5.5px; height:5.5px; border-radius:50%; background:currentColor; flex-shrink:0; }
  .tk-task-activity span[data-state=Ready] { color:var(--status-good); }
  .tk-task-activity span[data-state=Review], .tk-task-activity span[data-state="Check draft"] { color:var(--status-warning); }
  .tk-task-activity small { display:none; }
  .tk-task-activity strong { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:11.5px; font-weight:500; letter-spacing:-0.01em; color:var(--ink-muted); }
  .tk-folder-heading { display:flex; align-items:center; gap:3px; }
  .tk-folder-heading > button:first-child { flex:1; display:flex; min-width:0; align-items:center; gap:6px;
    background:none; border:0; text-align:left; padding:5px 4px; cursor:pointer; font:inherit; border-radius:6px; color:var(--ink-muted); }
  .tk-folder-heading > button:first-child:hover { background:var(--raised); }
  .tk-folder-heading > button:disabled { cursor:default; }
  .tk-folder-heading > button:last-child { width:26px; padding:0; }
  .tk-folder-heading svg { flex-shrink:0; }
  .tk-folder-heading span { min-width:0; display:grid; grid-template-columns:minmax(0,1fr); gap:2px; }
  .tk-folder-heading strong, .tk-folder-heading small { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .tk-folder-heading strong { font-size:13px; font-weight:600; color:var(--ink); }
  .tk-folder-heading small { font-size:11px; direction:rtl; text-align:left; }
  .tk-folder-group[data-active=true] .tk-folder-heading svg:not(.tk-chevron) { color:var(--accent); }
  .tk-folder-group .tk-session-row[data-selected=true] { background:var(--surface); box-shadow:var(--tk-shadow-sm); }
  [data-theme="dark"] .tk-folder-group .tk-session-row[data-selected=true] { background:var(--raised); box-shadow:none; }
  .tk-folder-group .tk-session-row[data-compact=true] { padding:3px 5px !important; gap:0 !important; }
  .tk-folder-group .tk-session-row[data-compact=true] button[aria-current],
  .tk-folder-group .tk-session-row[data-compact=true] button[title] { min-height:26px; }
  .tk-session-more.tk-ghost { width:23px; padding:0; height:24px; }
  .tk-folder-actions { margin-left:auto; }
  .tk-draft-tag { padding:1px 4px; font-size:10px; font-weight:500; color:var(--accent); }
  .tk-session-actions { display:flex; flex-wrap:wrap; padding:8px 8px 5px; gap:6px; }
  .tk-session-actions > * { flex:1 1 auto; min-width:0; }
  .tk-session-actions button { height:28px; padding-inline:8px; font-size:11.5px; white-space:nowrap; }
  .tk-new-session { display:flex; flex:1.15 1 auto; }
  .tk-new-session button:first-child { flex:1; border-radius:8px 0 0 8px; border-right:none; }
  .tk-new-session button + button { padding:0 7px; border-radius:0 8px 8px 0; border-left:1px solid color-mix(in srgb, var(--tk-cta-ink, #ffffff) 20%, transparent); }
  .tk-modal-card:has(.tk-session-settings) { gap:14px !important; padding:20px !important; width:min(560px,100%) !important; }
  .tk-modal-card:has(.tk-session-settings) > * { flex-shrink:0; min-width:0; }
  .tk-modal-card:has(.tk-session-settings) > div:first-child strong { font-size:17px !important; }
  .tk-modal-card:has(.tk-session-settings) > div:last-child button { height:34px; padding:0 14px; font-size:13px; }
  .tk-workspaces { grid-template-columns:minmax(0,1fr); max-height:clamp(128px,28vh,256px); overflow:auto; display:grid; gap:4px; }
  .tk-workspaces button { display:flex; align-items:center; min-width:0; gap:10px; background:none; border:1px solid var(--line);
    border-radius:9px; padding:10px 12px; cursor:pointer; text-align:left; font:inherit; color:var(--ink); }
  .tk-workspaces button:hover, .tk-session-settings summary:hover { background:var(--raised); }
  .tk-workspaces button[aria-pressed=true] { background:color-mix(in srgb,var(--accent) 6%,var(--surface)); border-color:var(--accent); }
  .tk-workspaces button svg { color:var(--accent); flex-shrink:0; }
  .tk-workspaces button span, .tk-session-settings summary span { min-width:0; flex:1; }
  .tk-workspaces strong, .tk-workspaces small, .tk-workspaces code, .tk-session-settings summary span { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .tk-workspaces strong { font-size:13px; }
  .tk-workspaces small { color:var(--ink-muted); font-size:12px; margin-top:4px; }
  .tk-workspaces code { max-width:32%; font-size:11px; color:var(--ink-muted); }
  .tk-session-settings { border:1px solid var(--line); border-radius:9px; font-size:12px; }
  .tk-session-settings summary { display:flex; align-items:center; gap:9px; padding:12px; cursor:pointer; border-radius:8px; }
  .tk-session-settings summary strong { font-size:11px; color:var(--accent); font-weight:600; }
  .tk-session-settings[open] summary .tk-chevron { transform:rotate(90deg); }
  .tk-session-controls { display:grid; grid-template-columns:minmax(0,1fr); padding:0 12px 12px; gap:8px; }
  .tk-session-controls fieldset { border:0; padding:0; margin:6px 0 0; display:flex; flex-wrap:wrap; gap:8px 16px; }
  .tk-session-controls legend { margin-bottom:8px; font-weight:600; }
  .tk-folder-picker { display:grid; gap:8px; grid-template-columns:minmax(0,1fr); }
  .tk-folder-input { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:end; gap:8px; }
  .tk-folder-input input { font-family:var(--mono); }
  .tk-folder-picker [role=alert] { font-size:13px; overflow-wrap:anywhere; border-left:3px solid #d97706; padding:4px 10px; }
  .tk-folder-list { max-height:clamp(108px,19vh,200px); overflow:auto; border:1px solid var(--line); border-radius:8px; padding:4px; }
  .tk-folder-list button, .tk-folder-list p {
    display:flex; width:100%; align-items:center; gap:8px; margin:0; padding:7px 9px; font:inherit;
    color:var(--ink-muted); font-size:13px; background:none; border:0; border-radius:5px; text-align:left;
  }
  .tk-folder-list button { cursor:pointer; color:var(--ink); }
  .tk-folder-list svg { flex:none; color:var(--accent); }
  .tk-folder-list span { overflow-wrap:anywhere; }
  .tk-folder-list button:hover, .tk-folder-list button:focus-visible { background:var(--raised); }
  .tk-start-agent p, .tk-session-hint { margin:4px 0 0; font-size:13px; line-height:1.5; color:var(--ink-muted); }
  .tk-start-agent button { min-height:32px; }
  .tk-starters { display:grid; gap:10px; grid-template-columns:repeat(2,minmax(0,1fr)); margin:10px 0 18px; }
  .tk-starters .tk-welcome-chip { flex-direction:row; align-items:center; gap:12px; padding:16px 14px; }
  .tk-starters small { display:block; font-size:12px; line-height:1.5; color:var(--ink-muted); margin-top:3px; }
  .tk-start-action { margin-left:auto; font-size:11px; color:var(--accent); white-space:nowrap; }
  .tk-start-footer { color:var(--ink-muted); border-top:1px solid var(--line); padding-top:12px; gap:6px; }
  .tk-start-footer code { flex:1 1 160px; }
  @container (max-width: 670px) {
    .tk-starters { grid-template-columns:1fr; gap:6px; margin-bottom:10px; }
    .tk-starters .tk-welcome-chip { padding:9px 12px; }
    .tk-start-agent { margin-bottom:16px; padding:12px; }
    .tk-start-git { margin:10px 0; }
  }
  @container (max-width: 440px) {
    .tk-start-agent > div { flex-basis:85% !important; }
    .tk-start-agent button { margin-left:18px; }
    .tk-start-footer code { flex-basis:100%; }
  }
  @media (prefers-reduced-motion: no-preference) {
    .tk-start { animation:tk-arrive 180ms ease-out; }
    @keyframes tk-arrive { from { opacity:.25; transform:translateY(4px); } }
  }
  .tk-welcome-chip:active {
    transform: scale(0.985);
  }
  .tk-nav-tab {
    border: none;
    background: transparent;
    color: var(--ink-muted);
    height: 27px;
    padding: 0 11px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    letter-spacing: -0.008em;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
    transition: background 140ms var(--tk-ease-out), color 140ms var(--tk-ease-out);
  }
  .tk-nav-tab:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--raised) 70%, transparent);
  }
  .tk-nav-tab[data-active="true"] {
    color: var(--ink);
    font-weight: 600;
    background: var(--raised);
    box-shadow: none;
  }
  .tk-modal-backdrop {
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }
  .tk-modal-card {
    border-radius: 12px !important;
    box-shadow: 0 22px 54px color-mix(in srgb, #000 30%, transparent), 0 0 0 1px color-mix(in srgb, var(--line) 85%, transparent);
  }
  .tk-popover-wrap {
    position: relative;
    display: inline-flex;
  }
  .tk-popover-menu {
    position: absolute;
    top: calc(100% + 5px);
    right: 0;
    min-width: 186px;
    padding: 5px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--surface);
    box-shadow: 0 12px 32px color-mix(in srgb, #000 22%, transparent);
    z-index: 65;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tk-popover-item {
    width: 100%;
    border: none;
    background: transparent;
    color: var(--ink);
    border-radius: 6px;
    padding: 6px 9px;
    font-size: 12px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    white-space: nowrap;
    transition: background 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-popover-item:hover:not(:disabled) {
    background: var(--raised);
  }
  .tk-popover-item:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .tk-popover-sep {
    height: 1px;
    background: var(--line);
    margin: 3px 4px;
  }
  .tk-toast-float {
    position: fixed;
    top: 50px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 68;
    max-width: min(440px, 86vw);
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-radius: 99px;
    border: 1px solid var(--line-strong);
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink);
    box-shadow: 0 8px 24px color-mix(in srgb, #000 18%, transparent);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }
  @starting-style {
    .tk-toast-float {
      opacity: 0;
      transform: translate(-50%, -6px);
    }
  }
  [data-theme="light"] .tk-toast-float {
    background: color-mix(in srgb, #ffffff 94%, var(--raised)) !important;
    box-shadow: 0 8px 24px rgba(15, 17, 23, 0.08), 0 1px 2px rgba(15, 17, 23, 0.04);
  }
  .tk-pr-more-menu {
    position: relative;
    display: inline-flex;
  }
  .tk-pr-more-menu > summary {
    list-style: none;
    height: 22px;
    width: 24px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .tk-pr-more-menu > summary::-webkit-details-marker {
    display: none;
  }
  .tk-composer-card {
    container-type: inline-size;
  }
  .tk-composer-access-select {
    min-width: 68px;
    max-width: 96px;
    flex: 0 1 88px;
  }
  @container (max-width: 640px) {
    .tk-composer-wide-only {
      display: none !important;
    }
  }
  @container (max-width: 470px) {
    .tk-composer-ctx-btn {
      display: none !important;
    }
  }
  @container (max-width: 440px) {
    .tk-composer-think-prefix {
      display: none;
    }
  }
  .tk-terminal-wrap input[type="search"],
  .tk-terminal-wrap input[type="text"],
  .tk-terminal-wrap [data-slot="input"] {
    height: 24px !important;
    min-height: 24px !important;
    font-size: 11.5px !important;
    padding: 0 8px !important;
    border-radius: 6px !important;
    border: 1px solid var(--line) !important;
    background: var(--surface) !important;
    box-shadow: none !important;
    outline: none !important;
  }
  .tk-terminal-wrap input:focus {
    border-color: var(--accent) !important;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 18%, transparent) !important;
  }
  [data-theme="light"] .tk-composer-dock-unit {
    background: var(--tk-composer-bg);
    border-color: var(--line-strong);
    box-shadow: 0 8px 30px rgba(17, 17, 16, 0.07), 0 1px 2px rgba(17, 17, 16, 0.04);
  }
  [data-theme="light"] .tk-composer-dock-unit:focus-within {
    background: var(--surface);
    border-color: color-mix(in srgb, var(--ink) 26%, var(--line-strong));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--ink) 6%, transparent), 0 8px 30px rgba(17, 17, 16, 0.07);
  }
  [data-theme="light"] .tk-composer-card {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }
  [data-theme="light"] .tk-composer-card:focus-within {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }
  [data-theme="light"] .tk-modal-card {
    box-shadow: 0 20px 50px rgba(20, 20, 19, 0.14), 0 0 0 1px var(--line);
  }
  [data-theme="light"] .tk-jump-latest {
    box-shadow: 0 6px 18px rgba(20, 20, 19, 0.09);
  }
  [data-theme="light"] .tk-chat-user-bubble {
    background: var(--raised);
    border: none;
  }
  [data-theme="light"] .tk-chat-steer .tk-chat-user-bubble {
    background: var(--raised);
    border: none;
  }
  [data-theme="light"] .tk-chat-body .tk-md {
    color: color-mix(in srgb, var(--ink) 90%, var(--ink-muted));
  }
  [data-theme="light"] .tk-chat-body .tk-md code {
    background: var(--tk-chip-bg);
    border-color: transparent;
  }
  [data-theme="light"] .tk-file-ref-btn {
    background: var(--tk-chip-bg);
    border-color: transparent;
    color: var(--ink);
  }
  [data-theme="light"] .tk-file-ref-btn:hover {
    background: color-mix(in srgb, var(--ink) 9%, var(--tk-chip-bg));
    border-color: transparent;
    color: var(--ink);
  }
  [data-theme="light"] .tk-chat-approval-bar {
    border-color: var(--line-strong);
    background: var(--tk-chrome-bg);
  }
  [data-theme="light"] .tk-needs-help-pill {
    background: color-mix(in srgb, var(--status-warning) 10%, var(--surface));
    border-color: transparent;
    color: var(--status-warning);
  }
  .tk-diff-card {
    container-type: inline-size;
    border-radius: 0 !important;
    box-shadow: none !important;
    transition: background 140ms var(--tk-ease-out);
  }
  .tk-diff-card-actions {
    opacity: 0.55;
    transition: opacity 140ms var(--tk-ease-out);
  }
  .tk-diff-card:hover .tk-diff-card-actions,
  .tk-diff-card:focus-within .tk-diff-card-actions {
    opacity: 1;
  }
  @container (max-width: 440px) {
    .tk-diff-card .tk-diff-secondary-action {
      display: none !important;
    }
    .tk-diff-card:hover .tk-diff-secondary-action {
      display: inline-flex !important;
    }
  }
  .tk-shell ::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .tk-shell ::-webkit-scrollbar-track {
    background: transparent;
  }
  .tk-shell ::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--ink-muted) 26%, transparent);
    border-radius: 99px;
  }
  .tk-shell ::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--ink-muted) 45%, transparent);
  }
  .tk-shell [data-slot='button']:is([data-pending], [data-busy]) {
    color: transparent !important;
  }
  @keyframes tk-pulse {
    0%, 100% { opacity: 0.35; transform: scale(0.92); }
    50% { opacity: 1; transform: scale(1.08); }
  }
  .tk-thinking-dot {
    width: 7px;
    height: 7px;
    border-radius: 99px;
    background: var(--accent);
    animation: tk-pulse 1.3s ease-in-out infinite;
    flex-shrink: 0;
  }
  @media (prefers-reduced-motion: reduce) {
    .tk-thinking-dot {
      animation: none;
    }
  }
  .tk-md {
    max-width: 820px;
    margin: 0 auto;
    color: var(--ink);
    font-size: 13.75px;
    line-height: 1.62;
    letter-spacing: -0.011em;
    word-wrap: break-word;
  }
  .tk-md strong {
    font-weight: 600;
    color: var(--ink);
  }
  .tk-md > *:first-child {
    margin-top: 0;
  }
  .tk-md h1,
  .tk-md h2,
  .tk-md h3,
  .tk-md h4,
  .tk-md h5,
  .tk-md h6 {
    color: var(--ink);
    font-weight: 620;
    line-height: 1.28;
    letter-spacing: -0.022em;
    margin: 1.35em 0 0.5em;
  }
  .tk-md h1 {
    font-size: 20px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }
  .tk-md h2 {
    font-size: 16.5px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--line);
  }
  .tk-md h3 { font-size: 14.5px; }
  .tk-md h4 { font-size: 13.5px; }
  .tk-md p { margin: 0 0 0.85em; }
  .tk-md ul,
  .tk-md ol {
    margin: 0 0 0.9em;
    padding-left: 22px;
  }
  .tk-md li { margin: 0.25em 0; }
  .tk-md li.tk-md-task {
    list-style: none;
    margin-left: -18px;
    display: flex;
    align-items: baseline;
    gap: 7px;
  }
  .tk-md a {
    color: var(--accent);
    text-decoration: none;
  }
  .tk-md a:hover {
    text-decoration: underline;
  }
  .tk-md code {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: -0.01em;
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--raised);
    border: 1px solid var(--line);
  }
  .tk-md blockquote {
    margin: 0 0 1em;
    padding: 2px 12px;
    border-left: 2px solid color-mix(in srgb, var(--ink-muted) 35%, var(--line));
    color: var(--ink-muted);
    background: transparent;
  }
  .tk-md blockquote > p:last-child {
    margin-bottom: 0;
  }
  .tk-md hr {
    border: none;
    border-top: 1px solid var(--line);
    margin: 1.4em 0;
  }
  .tk-md table {
    width: 100%;
    border-collapse: collapse;
    margin: 0 0 1em;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }
  .tk-md th,
  .tk-md td {
    padding: 7px 10px;
    border: 1px solid var(--line);
    text-align: left;
    vertical-align: top;
  }
  .tk-md th {
    background: var(--raised);
    font-weight: 600;
    color: var(--ink);
  }
  .tk-md img {
    max-width: 100%;
    border-radius: var(--radius);
    border: 1px solid var(--line);
  }
  .tk-needs-help-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1.5px 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 40%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 12%, var(--surface));
    color: var(--status-warning);
    font-size: 10px;
    font-weight: 600;
    line-height: 1.35;
    white-space: nowrap;
  }
  .tk-needs-help-pill[data-tone="critical"] {
    border-color: color-mix(in srgb, var(--status-critical) 40%, var(--line));
    background: color-mix(in srgb, var(--status-critical) 12%, var(--surface));
    color: var(--status-critical);
  }
  .tk-inbox-popover {
    transform-origin: top right;
    box-shadow: 0 12px 32px color-mix(in srgb, var(--ink) 16%, transparent);
    transition: opacity 150ms var(--tk-ease-out), transform 170ms var(--tk-ease-out);
  }
  @starting-style {
    .tk-inbox-popover {
      opacity: 0;
      transform: translateY(-4px) scale(0.97);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tk-inbox-popover {
      transition: opacity 120ms ease;
    }
  }
  /* Unified ApprovalQueue surface & accent primary CTA (replaces stark unstyled white button in dark mode) */
  .aui-approval-queue {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .aui-approval-queue .aui-approval-queue-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .aui-approval-queue .kit-agent-approval {
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--raised);
    padding: 10px 12px;
    box-shadow: none;
  }
  .aui-approval-queue .kit-agent-approval-actions {
    gap: 6px;
  }
  .aui-approval-queue .kit-agent-approval-actions button:first-child {
    background: var(--accent) !important;
    color: var(--surface) !important;
    border-color: var(--accent) !important;
    font-weight: 600;
  }
  .aui-approval-queue .kit-agent-approval-actions button:first-child:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .tk-repo-seg {
    max-width: 112px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tk-section-kicker {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--ink-muted);
    text-transform: uppercase;
    letter-spacing: 0.055em;
  }

  /* Settings modal clean horizontal rows */
  .tk-settings-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }
  .tk-settings-label {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink);
  }
  .tk-settings-hint {
    font-size: 11px;
    color: var(--ink-muted);
    margin-top: 1px;
  }

  /* Editorial Streaming Chat Thread (zero nested boxes for reasoning/tools) */
  .tk-task-heading { display:grid; min-width:0; gap:1px; line-height:1.2; }
  .tk-task-heading small { font-size:11px; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; direction:rtl; text-align:left; color:var(--ink-muted); }
  .tk-all-tasks { width:100%; display:flex; justify-content:space-between; padding:7px 7px 0; border:0; color:var(--ink-muted); background:transparent; font-size:11.5px; cursor:pointer; }
  .tk-all-tasks:hover { color:var(--accent); }
  .tk-task-finder { width:min(740px,91%); max-height:85%; display:flex; flex-direction:column; background:var(--surface); overflow:hidden; border-radius:14px; border:1px solid var(--line); box-shadow:var(--tk-shadow-lg); }
  .tk-task-finder header, .tk-task-finder footer { display:flex; gap:12px; align-items:center; padding:12px 18px; flex-shrink:0; }
  .tk-task-finder header { border-bottom:1px solid var(--line); }
  .tk-task-finder header > div { min-width:0; }
  .tk-task-finder input { flex:1; min-width:0; font:inherit; font-size:16px; color:var(--ink); background:transparent; border:0; }
  .tk-task-finder footer { border-top:1px solid var(--line); font-size:12px; color:var(--ink-muted); padding-block:8px; }
  .tk-task-finder footer span:first-child { margin-right:auto; }
  .tk-task-hits { padding:7px; min-height:0; overflow:auto; }
  .tk-task-hits p { padding:24px; text-align:center; color:var(--ink-muted); }
  .tk-task-hits button { display:grid; width:100%; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:4px 14px; border:0; border-radius:8px; color:var(--ink); background:transparent; padding:11px 14px; text-align:left; cursor:pointer; }
  .tk-task-hits button:disabled { cursor:default; opacity:.7; }
  .tk-task-hits button:enabled:hover { background:var(--raised); }
  .tk-task-hits button[data-selected=true] { background:color-mix(in srgb,var(--accent) 10%,var(--surface)); box-shadow:inset 3px 0 var(--accent); }
  .tk-task-hits strong, .tk-task-hits span, .tk-task-hits small { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .tk-task-hits strong { font-weight:600; font-size:14px; }
  .tk-task-hits span { font-size:12px; max-width:220px; color:var(--accent); }
  .tk-task-hits small, .tk-task-hits em { grid-column:1/-1; color:var(--ink-muted); font-size:12px; }
  .tk-task-hits small { direction:rtl; }
  .tk-task-hits em { font-style:normal; color:var(--ink); overflow-wrap:anywhere; }
  .tk-history-more { display:flex; justify-content:center; padding:5px 0; }
  .tk-draft-notice {
    display:flex; flex-wrap:wrap; gap:8px; align-items:center;
    padding:9px 12px; margin-bottom:8px; border-radius:9px; border:1px solid var(--line);
    background:var(--raised); color:var(--ink); font-size:12px;
  }
  .tk-draft-notice > span { flex:1 1 270px; }
  .tk-draft-card { width:min(760px, 92vw); padding:22px; background:var(--surface); font-size:13px; }
  .tk-draft-card h2 { margin:0; font-size:18px; }
  .tk-draft-card p { margin:6px 0 18px; color:var(--ink-muted); }
  .tk-draft-versions { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; max-height:55vh; overflow:auto; }
  .tk-draft-versions section { display:flex; flex-direction:column; align-items:flex-start; padding:16px;
    border:1px solid var(--line); border-radius:9px; background:var(--raised); }
  .tk-draft-versions pre { flex:1; width:100%; min-height:66px; white-space:pre-wrap; overflow-wrap:anywhere;
    user-select:text; font:inherit; line-height:1.55; }
  .tk-draft-card footer { display:flex; justify-content:flex-end; gap:8px; margin-top:18px; }
  .tk-history-state { padding:14px 18px; color:var(--ink-muted); text-align:center; font-size:13px; }
  .tk-chat-list {
    position:relative;
    overflow-anchor:none;
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 20px 26px 20px;
    overflow-y: auto;
    flex: 1 1 0%;
    min-height: 0;
  }
  .tk-chat-row {
    flex-shrink:0;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }
  .tk-chat-user {
    align-items: flex-end;
  }
  .tk-chat-user-bubble {
    max-width: 90%;
    padding: 10px 15px;
    border-radius: 15px 15px 4px 15px;
    background: var(--raised);
    border: none;
    color: var(--ink);
    font-size: 13.75px;
    line-height: 1.58;
    letter-spacing: -0.011em;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .tk-chat-steer {
    align-items: stretch;
  }
  .tk-chat-steer .tk-chat-user-bubble {
    max-width: 100%;
    border-radius: 13px;
    background: var(--raised);
    border: none;
    padding: 10px 14px;
    color: var(--ink);
  }
  .tk-chat-steer-kicker {
    font-size: 9.5px;
    font-weight: 650;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--ink-muted);
    margin-bottom: 3px;
  }
  .tk-chat-assistant {
    padding: 2px 0;
    border: none;
    background: transparent;
  }
  .tk-chat-assistant + .tk-chat-assistant {
    padding-top: 10px;
    border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
  }
  .tk-chat-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 20px;
  }
  .tk-chat-head-left {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .tk-chat-speaker {
    font-size: 12px;
    font-weight: 650;
    letter-spacing: -0.014em;
    color: var(--ink);
  }
  .tk-chat-model {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--ink-muted);
    opacity: 0.85;
  }
  .tk-chat-time {
    font-size: 10.5px;
    color: var(--ink-muted);
    opacity: 0.65;
  }
  .tk-chat-head-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .tk-chat-copy-btn {
    opacity: 0;
    transition: opacity 120ms var(--tk-ease-out);
  }
  .tk-chat-assistant:hover .tk-chat-copy-btn,
  .tk-chat-assistant:focus-within .tk-chat-copy-btn {
    opacity: 1;
  }
  .tk-chat-user-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    opacity: 0;
    transition: opacity 120ms var(--tk-ease-out);
    min-height: 20px;
  }
  .tk-chat-user:hover .tk-chat-user-actions,
  .tk-chat-user:focus-within .tk-chat-user-actions,
  .tk-chat-steer:hover .tk-chat-user-actions,
  .tk-chat-steer:focus-within .tk-chat-user-actions {
    opacity: 1;
  }
  .tk-hunk-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    padding: 4px 7px;
    border-radius: 6px;
    border: 1px solid transparent;
    transition: border-color 110ms var(--tk-ease-out), background 110ms var(--tk-ease-out);
  }
  .tk-hunk-row[data-active="true"] {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
    background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  }
  .tk-review-progress {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--raised);
    font-size: 11px;
    color: var(--ink-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .tk-review-progress-track {
    width: 34px;
    height: 4px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 12%, transparent);
    overflow: hidden;
    flex-shrink: 0;
  }
  .tk-review-progress-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--status-good);
    transition: width 160ms var(--tk-ease-out);
  }
  .tk-overlap-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 35%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 10%, var(--surface));
    color: var(--status-warning);
    font-size: 10.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .tk-overlap-pill:hover {
    background: color-mix(in srgb, var(--status-warning) 18%, var(--surface));
  }
  @keyframes tkTouchPulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.85); }
  }
  .tk-touch-pulse {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--status-good);
    display: inline-block;
    animation: tkTouchPulse 1.5s ease-in-out infinite;
    flex-shrink: 0;
  }
  /* Whisper-quiet single-line reasoning + tool activity trace (ZERO card boxes!) */
  .tk-turn-trace {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 1px 0 2px;
  }
  .tk-turn-trace-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    align-self: flex-start;
    padding: 2px 0;
    border: none;
    background: transparent;
    color: var(--ink-muted);
    font-size: 11.5px;
    font-weight: 450;
    font-family: var(--sans);
    cursor: pointer;
    opacity: 0.85;
    transition: opacity 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-turn-trace-toggle:hover {
    opacity: 1;
    color: var(--ink);
  }
  .tk-trace-chevron {
    font-size: 10px;
    width: 10px;
    text-align: center;
    line-height: 1;
  }
  .tk-turn-trace-body {
    border-left: 1.5px solid color-mix(in srgb, var(--line) 85%, transparent);
    padding: 2px 0 3px 11px;
    margin-left: 4px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .tk-trace-reasoning {
    font-size: 11.75px;
    line-height: 1.55;
    color: var(--ink-muted);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .tk-trace-tools {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tk-trace-tool-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .tk-trace-tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    align-self: flex-start;
    border: none;
    background: transparent;
    padding: 1px 0;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--ink-muted);
    text-align: left;
  }
  .tk-trace-tool-btn:hover {
    color: var(--ink);
  }
  .tk-trace-tool-glyph {
    font-size: 10px;
    width: 10px;
    text-align: center;
    color: var(--status-good);
  }
  .tk-trace-tool-glyph[data-status="running"] {
    color: var(--accent);
  }
  .tk-trace-tool-glyph[data-status="failed"],
  .tk-trace-tool-glyph[data-status="denied"] {
    color: var(--status-critical);
  }
  .tk-trace-tool-hint {
    font-family: var(--sans);
    font-size: 10px;
    opacity: 0.6;
  }
  .tk-trace-tool-out {
    margin: 2px 0 4px 16px;
    padding: 6px 9px;
    border-radius: 6px;
    background: var(--raised);
    font-family: var(--mono);
    font-size: 10.5px;
    line-height: 1.45;
    color: var(--ink-muted);
    max-height: 180px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .tk-chat-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .tk-chat-body .tk-md {
    max-width: none;
    margin: 0;
    color: color-mix(in srgb, var(--ink) 80%, var(--ink-muted));
    font-size: 13.75px;
    line-height: 1.62;
    letter-spacing: -0.011em;
  }
  .tk-chat-body .tk-md strong,
  .tk-chat-body .tk-md h1,
  .tk-chat-body .tk-md h2,
  .tk-chat-body .tk-md h3,
  .tk-chat-body .tk-md h4 {
    color: var(--ink);
  }
  .tk-chat-body .tk-md p {
    margin: 0 0 8px;
  }
  .tk-chat-body .tk-md p:last-child {
    margin-bottom: 0;
  }
  .tk-chat-body .tk-md ul,
  .tk-chat-body .tk-md ol {
    margin: 4px 0 8px;
    padding-left: 20px;
  }
  .tk-chat-body .tk-md li {
    margin: 3px 0;
  }
  .tk-chat-body .tk-md code {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: -0.01em;
    padding: 1px 5px;
    border-radius: 5px;
    background: color-mix(in srgb, var(--raised) 88%, var(--line));
    border: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
  }
  .tk-file-ref-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--mono);
    font-size: 11.75px;
    font-weight: 500;
    letter-spacing: -0.01em;
    padding: 0px 6px;
    border-radius: 5px;
    border: 1px solid var(--line);
    background: var(--tk-chip-bg);
    color: var(--ink);
    cursor: pointer;
    vertical-align: baseline;
    transition: background 120ms var(--tk-ease-out), border-color 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-file-ref-btn:hover {
    background: color-mix(in srgb, var(--accent) 12%, var(--tk-chip-bg));
    border-color: color-mix(in srgb, var(--accent) 45%, var(--line-strong));
    color: var(--accent);
  }
  .tk-file-ref-arrow {
    font-size: 10px;
    opacity: 0.55;
    transition: opacity 120ms var(--tk-ease-out), transform 120ms var(--tk-ease-out);
  }
  .tk-file-ref-btn:hover .tk-file-ref-arrow {
    opacity: 1;
    transform: translateX(1px);
  }
  .tk-hunk-accept-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 21px;
    padding: 0 9px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--tk-hunk-accept-bg) 85%, transparent);
    background: var(--tk-hunk-accept-bg);
    color: var(--tk-hunk-accept-ink);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: filter 120ms var(--tk-ease-out), transform 100ms var(--tk-ease-out);
  }
  .tk-hunk-accept-btn:hover:not(:disabled) {
    filter: brightness(1.07);
  }
  .tk-hunk-accept-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .tk-gh-gate {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 11px;
    margin: 2px -15px -13px;
    padding: 7px 15px;
    border-radius: 0;
    border: none;
    border-top: 1px solid color-mix(in srgb, var(--status-warning) 26%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 6%, var(--raised));
  }
  .tk-gh-gate[data-ready="true"] {
    border-top-color: color-mix(in srgb, var(--status-good) 28%, var(--line));
    background: color-mix(in srgb, var(--status-good) 6%, var(--raised));
  }
  [data-theme="light"] .tk-gh-gate {
    background: #fcf8ef;
    border-top-color: #ece0c4;
  }
  [data-theme="light"] .tk-gh-gate[data-ready="true"] {
    background: #f2fbf5;
    border-top-color: #cbead5;
  }
  .tk-gh-review-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 25px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid var(--line-strong);
    background: var(--surface);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    box-shadow: var(--tk-shadow-sm);
    cursor: pointer;
    transition: border-color 120ms var(--tk-ease-out), background 120ms var(--tk-ease-out), color 120ms var(--tk-ease-out);
  }
  .tk-gh-review-btn:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line-strong));
    background: var(--raised);
  }
  .tk-gh-review-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .tk-gh-train-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--mono);
    font-size: 10.5px;
    font-weight: 600;
    padding: 1.5px 7px;
    border-radius: 5px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 28%, transparent);
    background: color-mix(in srgb, var(--status-warning) 10%, var(--surface));
    color: var(--status-warning);
  }
  .tk-gh-train-pill[data-ready="true"] {
    border-color: color-mix(in srgb, var(--status-good) 30%, transparent);
    background: color-mix(in srgb, var(--status-good) 10%, var(--surface));
    color: var(--status-good);
  }
  [data-theme="light"] .tk-gh-train-pill {
    background: #fdf6e7;
    border-color: #ead8b3;
    color: #8a4b12;
  }
  [data-theme="light"] .tk-gh-train-pill[data-ready="true"] {
    background: #edf9f1;
    border-color: #bce5ca;
    color: #166534;
  }
  .tk-conn-card {
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface);
    padding: 12px 13px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-height: 156px;
    box-shadow: var(--tk-shadow-sm);
    transition: border-color 140ms var(--tk-ease-out);
  }
  .tk-conn-card:hover {
    border-color: var(--line-strong);
  }
  .tk-conn-footer {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px 6px;
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid color-mix(in srgb, var(--line) 70%, transparent);
  }
  .tk-conn-source-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    font-weight: 700;
    font-family: var(--mono);
    padding: 2px 7px;
    border-radius: 5px;
    border: 1px solid var(--line);
    background: var(--tk-chip-bg);
    color: var(--ink);
  }
  .tk-conn-source-pill[data-provider="jira"] {
    color: #1d4ed8;
    background: color-mix(in srgb, #2563eb 10%, var(--surface));
    border-color: color-mix(in srgb, #2563eb 26%, var(--line));
  }
  .tk-conn-source-pill[data-provider="confluence"] {
    color: #0f766e;
    background: color-mix(in srgb, #0d9488 10%, var(--surface));
    border-color: color-mix(in srgb, #0d9488 26%, var(--line));
  }
  .tk-conn-source-pill[data-provider="slack"] {
    color: #7e22ce;
    background: color-mix(in srgb, #9333ea 10%, var(--surface));
    border-color: color-mix(in srgb, #9333ea 26%, var(--line));
  }
  .tk-conn-source-pill[data-provider="teams"] {
    color: #4338ca;
    background: color-mix(in srgb, #4f46e5 10%, var(--surface));
    border-color: color-mix(in srgb, #4f46e5 26%, var(--line));
  }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="jira"] { color: #60a5fa; }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="confluence"] { color: #2dd4bf; }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="slack"] { color: #c084fc; }
  [data-theme="dark"] .tk-conn-source-pill[data-provider="teams"] { color: #818cf8; }
  .tk-chat-code-slot {
    min-width: 0;
  }
  .tk-stream-caret {
    display: inline-block;
    width: 6px;
    height: 13px;
    border-radius: 2px;
    background: var(--accent);
    animation: tk-pulse 0.9s ease-in-out infinite;
    vertical-align: middle;
  }
  .tk-chat-approvals {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 6px;
  }
  .tk-chat-approval-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 11px;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, var(--status-warning) 40%, var(--line));
    background: color-mix(in srgb, var(--status-warning) 7%, var(--surface));
    font-size: 12px;
  }
  .tk-chat-approval-info {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex-wrap: wrap;
  }
  .tk-jump-latest {
    position: absolute;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    padding: 4px 12px;
    border-radius: 99px;
    border: 1px solid var(--line-strong);
    background: var(--surface);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25);
  }
  /* Wave 50.2: Accessible keyboard focus rings across all interactive workbench controls */
  .tk-root button:focus-visible,
  .tk-root a:focus-visible,
  .tk-root [tabindex]:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  /* Wave 50.1: Responsive Mobile / Tablet PWA Companion Mode (<= 900px, zero overflow at 390px) */
  .tk-mobile-nav {
    display: none;
  }
  .tk-lazy-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 160px;
    font-size: 12px;
    color: var(--ink-muted);
    font-family: var(--mono);
  }
  @media (max-width: 1180px) {
    .tk-topbar {
      gap: 6px !important;
      padding: 0 10px !important;
    }
    .tk-topbar .tk-topbar-left {
      flex: 0 0 auto !important;
      overflow: visible !important;
    }
    .tk-topbar .tk-nav-tab {
      padding: 0 8px !important;
      font-size: 11.5px !important;
    }
    .tk-topbar .tk-topbar-context,
    .tk-topbar .tk-topbar-presence {
      display: none !important;
    }
  }
  @media (max-width: 900px) {
    .tk-root {
      overflow-x: hidden;
    }
    .tk-topbar {
      padding: 0 10px !important;
      gap: 6px !important;
    }
    .tk-topbar nav[aria-label="Primary views"],
    .tk-topbar .tk-topbar-context,
    .tk-topbar .tk-topbar-presence,
    .tk-topbar .tk-topbar-desktop-only {
      display: none !important;
    }
    .tk-resizer-v {
      display: none !important;
    }
    .tk-mobile-nav {
      display: flex;
      align-items: center;
      justify-content: space-around;
      gap: 4px;
      padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
      border-top: 1px solid var(--line);
      background: var(--surface);
      flex-shrink: 0;
      z-index: 30;
    }
    .tk-mobile-nav-btn {
      flex: 1 1 0;
      min-width: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 34px;
      padding: 0 4px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--ink-muted);
      font-size: 11px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
    }
    .tk-mobile-nav-btn[data-active="true"] {
      color: var(--accent);
      background: color-mix(in srgb, var(--accent) 10%, var(--raised));
      border-color: transparent;
      font-weight: 600;
    }
  }
  @media (max-width: 520px) {
    .tk-topbar .tk-topbar-kbd-btn {
      display: none !important;
    }
    .tk-inbox-popover {
      position: fixed !important;
      top: calc(var(--tk-bar-height, 44px) + 6px) !important;
      left: 12px !important;
      right: 12px !important;
      width: auto !important;
    }
  }
  /* Wave 71: Juice-1 UI/UX Craft Pass (Settings 2-column sidebar, calm Kanban, hairline Mesh, keyboard @mention popover) */
  .tk-settings-body {
    display: grid;
    grid-template-columns: 198px minmax(0, 1fr);
    flex: 1 1 0%;
    min-height: 0;
    overflow: hidden;
  }
  .tk-settings-nav {
    border-right: 1px solid var(--line);
    background: var(--tk-chrome-bg);
    padding: 12px 10px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    overflow-y: auto;
  }
  .tk-settings-nav-btn {
    width: 100%;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink-muted);
    border-radius: 7px;
    padding: 7px 9px;
    font-size: 12px;
    font-weight: 500;
    letter-spacing: -0.008em;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    text-align: left;
    transition: background 130ms var(--tk-ease-out), color 130ms var(--tk-ease-out), border-color 130ms var(--tk-ease-out);
  }
  .tk-settings-nav-btn:hover {
    background: color-mix(in srgb, var(--surface) 72%, transparent);
    color: var(--ink);
  }
  .tk-settings-nav-btn[data-active="true"] {
    background: var(--surface);
    color: var(--ink);
    font-weight: 600;
    border-color: var(--line);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 6%, transparent);
  }
  .tk-settings-pane {
    padding: 16px 20px 20px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .tk-settings-hook-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .tk-settings-hook-card {
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    padding: 9px 11px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    text-align: left;
    cursor: pointer;
    transition: border-color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out), transform 120ms var(--tk-ease-out);
  }
  .tk-settings-hook-card:hover {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--line-strong));
    background: var(--raised);
  }
  .tk-settings-hook-card:active {
    transform: scale(0.99);
  }
  @media (max-width: 660px) {
    .tk-settings-body {
      grid-template-columns: 1fr;
      grid-template-rows: auto minmax(0, 1fr);
    }
    .tk-settings-nav {
      border-right: none;
      border-bottom: 1px solid var(--line);
      flex-direction: row;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 8px 10px;
      gap: 4px;
    }
    .tk-settings-nav-btn {
      width: auto;
      flex-shrink: 0;
      padding: 5px 9px;
      font-size: 11.5px;
    }
    .tk-settings-hook-grid {
      grid-template-columns: 1fr;
    }
  }
  .tk-kanban-board {
    display: grid;
    grid-template-columns: repeat(4, minmax(216px, 1fr));
    gap: 14px;
    align-items: start;
    overflow-x: auto;
    padding-bottom: 4px;
  }
  .tk-kanban-col {
    min-height: 268px;
    display: flex;
    flex-direction: column;
    gap: 9px;
    border-radius: 9px;
    padding: 4px;
    transition: background 140ms var(--tk-ease-out), box-shadow 140ms var(--tk-ease-out);
  }
  .tk-kanban-col[data-drop-target="true"] {
    background: color-mix(in srgb, var(--accent) 7%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 48%, var(--line));
  }
  .tk-kanban-dropzone {
    min-height: 152px;
    border: 1px dashed var(--line-strong);
    border-radius: 9px;
    background: color-mix(in srgb, var(--raised) 44%, transparent);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 18px 10px;
    text-align: center;
    color: var(--ink-muted);
    font-size: 11px;
  }
  .tk-kanban-card {
    border-radius: 9px;
    border: 1px solid var(--line);
    background: var(--surface);
    padding: 10px 11px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    cursor: grab;
    box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 5%, transparent);
    transition: border-color 140ms var(--tk-ease-out), box-shadow 140ms var(--tk-ease-out), transform 140ms var(--tk-ease-out);
  }
  .tk-kanban-card:hover {
    border-color: var(--line-strong);
    box-shadow: 0 4px 12px color-mix(in srgb, var(--ink) 8%, transparent);
    transform: translateY(-1px);
  }
  .tk-kanban-card:active {
    cursor: grabbing;
  }
  .tk-mesh-cols {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border-top: 1px solid var(--line);
    padding-top: 14px;
    align-items: start;
  }
  .tk-mesh-col {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  .tk-mesh-col:not(:first-child) {
    border-left: 1px solid var(--line);
    padding-left: 16px;
  }
  .tk-mesh-col:not(:last-child) {
    padding-right: 16px;
  }
  @media (max-width: 1040px) {
    .tk-mesh-cols {
      grid-template-columns: 1fr;
      gap: 16px;
    }
    .tk-mesh-col:not(:first-child) {
      border-left: none;
      border-top: 1px solid var(--line);
      padding-left: 0;
      padding-top: 14px;
    }
    .tk-mesh-col:not(:last-child) {
      padding-right: 0;
    }
  }
  .tk-mention-row {
    width: 100%;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ink);
    border-radius: 6px;
    padding: 6px 8px;
    font-size: 11.5px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-align: left;
    transition: background 110ms var(--tk-ease-out), border-color 110ms var(--tk-ease-out);
  }
  .tk-mention-row:hover,
  .tk-mention-row[data-active="true"] {
    background: color-mix(in srgb, var(--accent) 10%, var(--surface));
    border-color: color-mix(in srgb, var(--accent) 35%, var(--line));
  }

  dialog.tk-modal-backdrop {
    width: 100%; height: 100%; max-width: none; max-height: none;
    margin: 0; border: 0; color: var(--ink);
  }
  dialog.tk-modal-backdrop::backdrop { background: transparent; }
  .tk-shell[data-density="comfortable"] { --tk-step: 3px; --tk-bar-height: 50px; }
  .tk-shell[data-density="spacious"] { --tk-step: 6px; --tk-bar-height: 56px; }
  .tk-shell :is(.tk-primary-cta, .tk-composer-card button[type=submit], .aui-approval-queue .kit-agent-approval-actions button:first-child):enabled {
    background: var(--tk-cta-bg, var(--tk-action)) !important; color: var(--tk-cta-ink, #ffffff) !important;
  }
  .tk-shell :is(.tk-primary-cta, .tk-composer-card button[type=submit]):enabled:hover { filter: brightness(.94); }
  .tk-shell :is(button, select, input, textarea, [role=separator]):focus-visible {
    outline: 2px solid color-mix(in srgb, var(--accent) 72%, var(--ink));
    outline-offset: -2px;
  }
  .tk-shell .tk-resizer-v:focus-visible, .tk-shell .tk-resizer-h:focus-visible { background: var(--accent); }
  .tk-layout, .tk-repo-select { min-width: 0; }
  :is(.tk-layout, .tk-repo-select, .tk-toolbar-select, .tk-sidebar-project-select, .tk-composer-access-select) [data-slot="field-box"] {
    min-height: 27px !important;
    height: 27px !important;
    border-radius: 8px !important;
    border: 1px solid transparent !important;
    background: color-mix(in srgb, var(--ink) 4.5%, transparent) !important;
    box-shadow: none !important;
    font-size: 11.5px !important;
    transition: border-color 140ms var(--tk-ease-out), background 140ms var(--tk-ease-out);
  }
  :is(.tk-layout, .tk-repo-select, .tk-toolbar-select, .tk-sidebar-project-select, .tk-composer-access-select) [data-slot="field-box"]:hover {
    border-color: transparent !important;
    background: color-mix(in srgb, var(--ink) 8%, transparent) !important;
  }
  :is(.tk-layout, .tk-repo-select, .tk-toolbar-select, .tk-sidebar-project-select, .tk-composer-access-select) button[aria-haspopup="listbox"] {
    min-height: 27px !important;
    height: 27px !important;
    font-size: 11.5px !important;
    padding: 0 9px !important;
    border-radius: 8px !important;
    border: 1px solid transparent !important;
    background: color-mix(in srgb, var(--ink) 4.5%, transparent) !important;
    box-shadow: none !important;
    color: var(--ink) !important;
  }
  :is(.tk-layout, .tk-repo-select, .tk-toolbar-select, .tk-sidebar-project-select) button[aria-haspopup="listbox"]:hover {
    background: color-mix(in srgb, var(--ink) 8%, transparent) !important;
  }
  .tk-composer-access-select [data-slot="field-box"] {
    min-height: 25px !important;
    height: 25px !important;
    border-color: transparent !important;
    background: transparent !important;
  }
  .tk-composer-access-select [data-slot="field-box"]:hover {
    border-color: transparent !important;
    background: var(--raised) !important;
  }
  .tk-composer-access-select button[aria-haspopup="listbox"] {
    min-height: 25px !important;
    height: 25px !important;
    font-size: 11.5px !important;
    background: transparent !important;
    color: var(--ink-muted) !important;
  }
  .tk-composer-access-select button[aria-haspopup="listbox"]:hover {
    background: var(--raised) !important;
    color: var(--ink) !important;
  }
  .tk-brand-mark {
    width: 20px;
    height: 20px;
    border-radius: 6px;
    background: var(--tk-cta-bg, var(--ink));
    color: var(--tk-cta-ink, var(--surface));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: -0.04em;
    flex-shrink: 0;
  }
  .tk-layout { width: 98px; flex-shrink: 0; }
  .tk-repo-select { display: none; width: 108px; flex-shrink: 0; }
  .tk-review-header { container: review / inline-size; z-index: var(--z-sticky); }
  .tk-review-header > div:first-child { flex-wrap: wrap; row-gap: 4px !important; }
  .tk-review-header > div:first-child > div:nth-child(2) { flex-wrap: wrap; max-width: 100%; }
  @container review (max-width: 885px) {
    .tk-review-header .tk-repo-select { display: block; }
    .tk-review-header .tk-repo-select + .tk-repos { display: none; }
    .tk-review-header > div:first-child > div:first-child { min-width: 190px !important; }
  }
  .tk-docked-tree { display: contents; }
  .tk-file-picker {
    display: flex; position: absolute; inset: 0 auto 0 0; z-index: 3;
    background: var(--surface); border-right: 1px solid var(--line);
    box-shadow: var(--tk-shadow-md);
  }
  .tk-file-picker .tk-resizer-v { display: none; }
  .tk-diff-scroll[data-style=split] > div { max-width: 2100px; margin-inline: auto; }
  .tk-diff-card > div:first-child { flex-wrap: wrap !important; }
  .tk-approval-banner { overflow-wrap: anywhere; }
  @media (min-width: 901px) {
    .tk-shell .tk-topbar { height: var(--tk-bar-height) !important; gap: 8px !important; }
    .tk-topbar > div:last-child { min-width: max-content; }
    .tk-topbar nav[aria-label="Primary views"] {
      background: transparent !important; border-color: transparent !important;
    }
    .tk-shell .tk-nav-tab { font-size: 12.5px; height: calc(28px + var(--tk-step)); padding: 0 11px; border-radius: 999px; }
    .tk-shell .tk-nav-tab[data-active=true] {
      background: var(--raised); border-color: transparent; border-radius: 999px;
      box-shadow: none; color: var(--ink); font-weight: 600;
    }
    .tk-chat-title, .tk-review-header > div:first-child {
      min-height: calc(44px + var(--tk-step)) !important;
    }
    .tk-chat-title strong { font-size: 14px !important; letter-spacing: -.02em; }
    .tk-shell .tk-session-row { padding-block: calc(4.5px + var(--tk-step)) !important; }
    .tk-shell .tk-approval-banner { padding-block: calc(8px + var(--tk-step)) !important; }
    .tk-shell .tk-composer-card { padding-block: calc(7px + var(--tk-step)) !important; }
    .tk-shell .tk-chat-list { gap: calc(14px + var(--tk-step)); }
    .tk-shell .tk-md, .tk-shell .tk-chat-user-bubble { font-size: 13.75px; line-height: 1.58; }
    .tk-shell .tk-ghost-sm, .tk-shell .tk-seg, .tk-shell .tk-pane-btn {
      min-height: calc(24px + var(--tk-step)); font-size: 12px;
    }
    .tk-shell .tk-rail-btn:is(:hover,:focus-visible)::after {
      content: attr(aria-label); position: fixed; left: 50px; z-index: 6;
      border: 1px solid var(--line); padding: 5px 9px; background: var(--surface);
      color: var(--ink); border-radius: 6px; pointer-events: none; white-space: nowrap;
      box-shadow: var(--tk-shadow-sm);
    }
  }
  @media (min-width: 1800px) {
    .tk-shell .tk-md,.tk-shell .tk-chat-user-bubble { font-size: 14.5px; }
    .tk-shell .tk-nav-tab { font-size: 12.5px; }
    .tk-diff-card > div:first-child { justify-content: flex-start !important; gap: 20px !important; }
  }

  .tk-decisions { width: min(100%,1120px); margin-inline: auto; font-size: 13px; }
  .tk-decision,.tk-decision-actions { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
  .tk-decision { padding: 12px 0; justify-content:space-between; border-bottom:1px solid var(--line); }
  .tk-decision > div:first-child { flex:1 1 360px; min-width:0; }
  .tk-decision code,.tk-decision pre { display:block; margin:8px 0; white-space:pre-wrap; overflow-wrap:anywhere; }
  .tk-decision summary { cursor:pointer; color:var(--ink-muted); }
  .tk-chat-dock .tk-approval-banner { max-height: 22vh; overflow:auto; }
  .tk-chat-dock .tk-approval-banner > div > div:first-child { flex-wrap:wrap; }
  .tk-chat-dock .tk-approval-banner > div > div:first-child > div:first-child { flex:1 1 180px; }
  .tk-chat-dock .tk-approval-banner:has(details[open],textarea) { max-height:36vh; }
  .tk-approval-cmd {
    display: block;
    margin-top: 3px;
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
    background: var(--surface);
    font-family: var(--mono);
    font-size: 11.75px;
    line-height: 1.4;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .tk-request-details { min-width:0; font-size:11.5px; }
  .tk-request-details summary { color:var(--ink-muted); cursor:pointer; padding:2px 0; font-weight:500; transition: color 120ms var(--tk-ease-out); }
  .tk-request-details summary:hover { color:var(--ink); }
  .tk-request-details pre { margin:5px 0; padding:8px; border:1px solid var(--line); border-radius:6px; background:var(--surface); white-space:pre-wrap; overflow-wrap:anywhere; font:11.5px/1.5 var(--mono); }
  .tk-approval-banner button[hidden] { display:none; }

  .tk-work-pair { display:grid; flex-shrink:0; gap:18px; align-items:start; }
  .tk-work-history { display:flex; flex-direction:column; gap:12px; min-width:0; }
  .tk-cluster-stage { flex:1; min-height:620px; display:flex; flex-direction:column; }
  .tk-attention { display:flex; flex-shrink:0; max-height:200px; flex-direction:column; gap:7px; padding:14px; background:var(--tk-chrome-bg); overflow:auto; }
  .tk-attention button {
    text-align:left;
    white-space:normal;
    height:auto;
    padding:8px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--tk-shadow-sm);
    font-size: 11.5px;
    line-height: 1.4;
    transition: border-color 130ms var(--tk-ease-out), background 130ms var(--tk-ease-out);
  }
  .tk-attention button:hover {
    border-color: var(--line-strong);
    background: var(--raised);
  }
  .tk-attention strong {
    display:block;
    font-size:10.5px;
    font-weight:650;
    text-transform:uppercase;
    letter-spacing:0.055em;
    color:var(--ink-muted);
    margin-top:4px;
    overflow-wrap:anywhere;
  }
  .tk-attention strong:first-child { margin-top: 0; }
  @media(min-width:1700px) {
    .tk-pr-inspecting { display:grid !important; grid-template-columns:minmax(0,1fr) minmax(550px,.9fr); align-content:start; }
    .tk-pr-inspecting > :not(.tk-pr-inspector) { grid-column:1; min-width:0; }
    .tk-pr-inspector { grid-column:2; grid-row:1 / span 8; min-width:0; overflow:auto; max-height:60vh;
      padding:10px 16px; border-left:1px solid var(--line); border-top:0 !important; }

    .tk-work-pair { grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
    .tk-cluster-stage { display:grid; grid-template-columns:minmax(0,1fr) 304px; }
    .tk-attention { max-height:none; border-left:1px solid var(--line); }
  }

  .tk-search-results { display:flex; gap:18px; min-height:0; flex:1; }
  .tk-current-hit { box-shadow:inset 3px 0 var(--accent); }
  .tk-code-preview { flex:1.25; min-width:0; padding:18px; overflow:auto; border:1px solid var(--line); border-radius:10px; background:var(--surface); font-size:13px; }
  .tk-code-preview pre { line-height:1.7; width:max-content; min-width:100%; }
  .tk-code-preview [data-current=true] { display:block; background:color-mix(in srgb,var(--accent) 16%, transparent); }
  .tk-diff-scroll { container: patches / inline-size; }
  .tk-review-stack { display:grid; gap:14px; }
  .tk-discussion-nav {
    display: inline-flex;
    width: fit-content;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    font-size: 11.5px;
    position: sticky;
    top: 6px;
    z-index: 2;
    padding: 2px 8px;
    background: color-mix(in srgb, var(--status-warning) 10%, var(--surface));
    border: none;
    border-radius: 999px;
    box-shadow: none;
  }
  .tk-threads { overflow-wrap:anywhere; min-width:0; }
  @container patches (min-width: 1250px) {
    .tk-review-stack:has(.tk-threads) { grid-template-columns:minmax(0,1fr) 282px; }
    .tk-threads { position:sticky; top:0; align-self:start; max-height:70vh; overflow:auto; }
  }
  @media(max-width:1100px) { .tk-search-results { flex-direction:column; } }
  .tk-qr-paper {
    background: #ffffff;
    color: #0f172a;
    padding: 8px;
    border-radius: 8px;
    border: 1px solid var(--line);
    display: flex;
    align-items: center;
    justify-content: center;
  }
`;
