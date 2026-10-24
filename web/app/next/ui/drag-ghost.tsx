import { createPortal } from 'react-dom';
import Icon, { type TIconName } from '@/next/ui/icon';
import { usePortalContainer } from '@/next/ui/portal';
import { usePresence } from '@/next/ui/presence';
import type { IGhost } from '@/next/ui/use-drag';

/** The ghost stays this long after the drop, fading out. */
const GHOST_EXIT_MS = 180;

interface IDragGhostProps<K extends string> {
  /** useDrag's ghost: null when nothing is carried; the last one is drawn while it fades. */
  ghost: IGhost<K> | null;
  /** The ghost's own ref from useDrag: it follows the pointer through --gx and --gy. */
  nodeRef: (node: HTMLElement | null) => void;
  iconOf: (kind: K) => TIconName;
}

/**
 * What follows the pointer while a row is carried. It sits in the shell's portal, clear of the transform of a drawer
 * or a dock, which would carry a fixed element with it.
 */
const DragGhost = <K extends string>({ ghost, nodeRef, iconOf }: IDragGhostProps<K>) => {
  const host = usePortalContainer()?.current ?? null;
  const { value, state } = usePresence(ghost, GHOST_EXIT_MS);
  if (!value) return null;
  const body = (
    <div ref={nodeRef} className="hx-dragghost" data-state={state} data-kind={value.kind} aria-hidden="true">
      <Icon name={iconOf(value.kind)} size="sm" />
      <span className="hx-dragghost__title">{value.label}</span>
    </div>
  );
  return host ? createPortal(body, host) : body;
};

export default DragGhost;
