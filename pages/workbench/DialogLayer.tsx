import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

// Keep the native modal in the workbench theme subtree. showModal makes the rest
// of the document inert and close restores the element that launched this layer.
export function DialogLayer({ title, children, style, onDismiss, dismissOutside = true }: {
  title: string;
  children: ReactNode;
  style: CSSProperties;
  onDismiss: () => void;
  dismissOutside?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="tk-modal-backdrop" aria-label={title} style={style}
      onCancel={e => { e.preventDefault(); onDismiss(); }}
      onClick={e => { if (dismissOutside && e.target === e.currentTarget) onDismiss(); }}
      onKeyDown={e => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
        if (e.key !== 'Tab') return;
        const controls = [...e.currentTarget.querySelectorAll<HTMLElement>(
          'button, input, textarea, select, a[href], [tabindex]',
        )].filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        if (first && last && document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}>
      {children}
    </dialog>
  );
}
