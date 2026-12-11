/**
 * Interactive Visual Regression Diff Curtain Slider (`pages/workbench/VisualDiffSlider.tsx`).
 *
 * Wave 45.2: Lets operators compare Before (baseline) vs After (current) screenshots with:
 * - Draggable Before/After Curtain Slider (mouse/touch + keyboard arrows)
 * - Crimson Pixel-Diff Overlay view
 * - Side-by-Side comparison
 */
import { useRef, useState } from 'react';
import { layoutPoint } from '@mistriwork/mistri/page';

export interface VisualDiffSliderProps {
  readonly beforeSrc: string;
  readonly afterSrc: string;
  readonly overlaySrc?: string | null;
  readonly label: string;
  readonly diffPct?: number;
}

export function VisualDiffSlider({
  beforeSrc,
  afterSrc,
  overlaySrc,
  label,
  diffPct,
}: VisualDiffSliderProps) {
  const [mode, setMode] = useState<'curtain' | 'overlay' | 'side'>('curtain');
  const [splitPct, setSplitPct] = useState(50);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const updateFromPointer = (ev: { clientX: number; clientY: number }) => {
    const el = trackRef.current;
    if (!el || el.offsetWidth <= 0) return;
    const pt = layoutPoint(ev, el);
    const pct = Math.max(0, Math.min(100, Math.round((pt.x / el.offsetWidth) * 100)));
    setSplitPct(pct);
  };

  return (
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
          padding: '6px 10px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--raised)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5 }}>
          <strong>{label}</strong>
          {diffPct != null && (
            <span
              className="tk-badge tk-num"
              style={{
                fontFamily: 'var(--mono)',
                fontSize: 10,
                color: diffPct > 1 ? 'var(--status-warning)' : 'var(--status-good)',
              }}
            >
              {diffPct.toFixed(2)}% delta
            </span>
          )}
        </div>
        <div className="tk-seg-track">
          <button
            type="button"
            className="tk-seg"
            data-active={mode === 'curtain' ? 'true' : undefined}
            onClick={() => setMode('curtain')}
          >
            Curtain
          </button>
          {overlaySrc && (
            <button
              type="button"
              className="tk-seg"
              data-active={mode === 'overlay' ? 'true' : undefined}
              onClick={() => setMode('overlay')}
            >
              Pixel Overlay
            </button>
          )}
          <button
            type="button"
            className="tk-seg"
            data-active={mode === 'side' ? 'true' : undefined}
            onClick={() => setMode('side')}
          >
            Side-by-Side
          </button>
        </div>
      </div>

      {mode === 'curtain' && (
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label={`Before and after curtain comparison for ${label}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={splitPct}
          onPointerDown={(ev) => {
            ev.currentTarget.setPointerCapture?.(ev.pointerId);
            updateFromPointer(ev);
          }}
          onPointerMove={(ev) => {
            if (ev.buttons === 1) updateFromPointer(ev);
          }}
          onKeyDown={(ev) => {
            if (ev.key === 'ArrowLeft') {
              ev.preventDefault();
              setSplitPct((p) => Math.max(0, p - 5));
            } else if (ev.key === 'ArrowRight') {
              ev.preventDefault();
              setSplitPct((p) => Math.min(100, p + 5));
            }
          }}
          style={{
            position: 'relative',
            userSelect: 'none',
            cursor: 'ew-resize',
            overflow: 'hidden',
            background: 'var(--ground)',
          }}
        >
          <img
            src={afterSrc}
            alt={`${label} after`}
            draggable={false}
            style={{ display: 'block', width: '100%', height: 'auto' }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
              pointerEvents: 'none',
            }}
          >
            <img
              src={beforeSrc}
              alt={`${label} baseline`}
              draggable={false}
              style={{ display: 'block', width: '100%', height: 'auto' }}
            />
          </div>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: `${splitPct}%`,
              width: 2,
              background: 'var(--accent)',
              transform: 'translateX(-1px)',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: 24,
                height: 24,
                borderRadius: 999,
                background: 'var(--accent)',
                color: 'var(--surface)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 10,
                fontWeight: 700,
                boxShadow: '0 2px 8px color-mix(in srgb, var(--ink) 30%, transparent)',
              }}
            >
              ↔
            </div>
          </div>
          <span
            style={{
              position: 'absolute',
              top: 8,
              left: 8,
              fontSize: 10,
              fontFamily: 'var(--mono)',
              padding: '2px 6px',
              borderRadius: 4,
              background: 'color-mix(in srgb, var(--surface) 88%, transparent)',
              border: '1px solid var(--line)',
              color: 'var(--ink)',
              pointerEvents: 'none',
            }}
          >
            Baseline ({splitPct}%)
          </span>
          <span
            style={{
              position: 'absolute',
              top: 8,
              right: 8,
              fontSize: 10,
              fontFamily: 'var(--mono)',
              padding: '2px 6px',
              borderRadius: 4,
              background: 'color-mix(in srgb, var(--surface) 88%, transparent)',
              border: '1px solid var(--line)',
              color: 'var(--ink)',
              pointerEvents: 'none',
            }}
          >
            Current
          </span>
        </div>
      )}

      {mode === 'overlay' && overlaySrc && (
        <div style={{ background: 'var(--ground)' }}>
          <img
            src={overlaySrc}
            alt={`${label} pixel diff overlay`}
            style={{ display: 'block', width: '100%', height: 'auto' }}
          />
        </div>
      )}

      {mode === 'side' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, background: 'var(--line)' }}>
          <div style={{ background: 'var(--surface)' }}>
            <div style={{ fontSize: 10, fontFamily: 'var(--mono)', padding: '3px 8px', color: 'var(--ink-muted)', borderBottom: '1px solid var(--line)' }}>
              Baseline
            </div>
            <img src={beforeSrc} alt={`${label} baseline`} style={{ display: 'block', width: '100%', height: 'auto' }} />
          </div>
          <div style={{ background: 'var(--surface)' }}>
            <div style={{ fontSize: 10, fontFamily: 'var(--mono)', padding: '3px 8px', color: 'var(--ink-muted)', borderBottom: '1px solid var(--line)' }}>
              Current
            </div>
            <img src={afterSrc} alt={`${label} current`} style={{ display: 'block', width: '100%', height: 'auto' }} />
          </div>
        </div>
      )}
    </div>
  );
}
