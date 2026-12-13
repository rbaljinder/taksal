import { DialogLayer } from './DialogLayer.tsx';
/**
 * Shared Studio Modal Shell & Footer Primitives (`pages/workbench/ModalPrimitives.tsx`).
 */
import type { ReactNode } from 'react';
import { UiIcon } from './uiPrimitives.tsx';

export function ModalShell({
  title,
  onClose,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  return (
    <DialogLayer title={title} onDismiss={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'color-mix(in srgb, var(--ink) 45%, transparent)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 80,
      }}
    >
      <div
        className="tk-modal-card"
        style={{
          width: 'min(520px, 100%)',
          maxHeight: '88vh',
          overflow: 'auto',
          borderRadius: 'var(--radius)',
          border: '1px solid var(--line)',
          background: 'var(--surface)',
          color: 'var(--ink)',
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '-0.01em' }}>{title}</strong>
          <button
            type="button"
            className="tk-ghost tk-ghost-sm"
            aria-label="Close modal"
            onClick={onClose}
          >
            <UiIcon name="close" size={14} />
          </button>
        </div>
        {children}
      </div>
    </DialogLayer>
  );
}

export function ModalFooter({
  busy,
  disabled,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly confirmLabel: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
      <button type="button" className="tk-btn-secondary" onClick={onCancel}>
        Cancel
      </button>
      <button
        type="button"
        className="tk-primary-cta"
        disabled={busy || disabled}
        onClick={onConfirm}
      >
        {busy ? 'Working…' : confirmLabel}
      </button>
    </div>
  );
}
