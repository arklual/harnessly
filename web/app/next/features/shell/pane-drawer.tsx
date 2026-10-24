import { useRef, type ReactNode } from 'react';
import { t } from '@/next/i18n';
import { usePresence } from '@/next/ui/presence';
import usePaneSwipe from '@/next/features/shell/use-pane-swipe';
import usePaneWidth from '@/next/features/shell/use-pane-width';
import usePaneMotion, { paneExitMs, usePaneMax } from '@/next/features/shell/use-pane-motion';

export interface IPaneDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Wide: the pane takes the whole stage on desktop. */
  wide?: boolean;
  children: ReactNode;
}

/**
 * The right pane's frame: a column at the right of the stage on desktop; on the phone a sheet over the chat that
 * slides in from the right and goes with a swipe to the right or a tap on the scrim. Its content is the pane feature's.
 */
const PaneDrawer = ({ open, onClose, wide = false, children }: IPaneDrawerProps) => {
  const paneRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const presence = usePresence(open ? true : null, paneExitMs());
  usePaneMotion(paneRef, open);
  usePaneMax(paneRef, wide, presence.value !== null);
  usePaneSwipe(paneRef, scrimRef, open, onClose);
  const onSplit = usePaneWidth(paneRef, presence.value !== null);
  if (presence.value === null) return null;
  return (
    <>
      <div
        ref={scrimRef}
        className="hx-pane-scrim"
        data-state={presence.state}
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        ref={paneRef}
        className="hx-pane"
        data-state={presence.state}
        data-max={wide || undefined}
        aria-label={t('next.pane.label')}
      >
        <div className="hx-pane__split" aria-hidden="true" onPointerDown={onSplit}>
          <span />
        </div>
        {children}
      </aside>
    </>
  );
};

export default PaneDrawer;
