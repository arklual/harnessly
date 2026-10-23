// A sheet from the bottom of the phone screen over a scrim (mobile.css of the design): it rises in 420 ms, leaves in
// 280 ms, closes on the scrim, on Esc and on a swipe down past a third of its height.
import { useEffect, useRef, type ReactNode } from 'react';
import { usePortalContainer } from '@/next/ui/portal';
import { usePresentFlag } from '@/next/ui/presence';
import { createPortal } from 'react-dom';

export const SHEET_EXIT_MS = 280;

interface ISheetProps {
  open: boolean;
  onClose: () => void;
  label: string;
  className?: string;
  children: ReactNode;
}

const Sheet = ({ open, onClose, label, className, children }: ISheetProps) => {
  const { mounted, state } = usePresentFlag(open, SHEET_EXIT_MS);
  const container = usePortalContainer();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // The swipe writes the offset straight into the element and decides on release (mobile.css: no state per frame).
  useEffect(() => {
    const sheet = ref.current;
    if (!sheet || !open) return;
    let startY: number | null = null;
    let dy = 0;
    const down = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') return;
      startY = event.clientY;
      dy = 0;
    };
    const move = (event: PointerEvent) => {
      if (startY === null) return;
      dy = Math.max(0, event.clientY - startY);
      sheet.style.setProperty('--hx-sheet-dy', `${dy}px`);
      sheet.dataset.drag = 'true';
    };
    const up = () => {
      if (startY === null) return;
      startY = null;
      delete sheet.dataset.drag;
      sheet.style.removeProperty('--hx-sheet-dy');
      if (dy > sheet.offsetHeight / 3) onClose();
    };
    sheet.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      sheet.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [open, onClose]);

  if (!mounted) return null;
  const body = (
    <>
      <div className="hx-sheet-scrim" data-state={state} aria-hidden="true" onClick={onClose} />
      <div
        ref={ref}
        className={className ? `hx-sheet ${className}` : 'hx-sheet'}
        data-state={state}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
      >
        <span className="hx-sheet__grip" aria-hidden="true" />
        {children}
      </div>
    </>
  );
  return container?.current ? createPortal(body, container.current) : body;
};

export default Sheet;
