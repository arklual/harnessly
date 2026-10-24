import { useLayoutEffect, useRef, type RefObject } from 'react';

const DURATION_MS = 280;
const EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * Rows that change place slide there instead of jumping (FLIP). Every element under `root` that carries `data-flip`
 * (an id) is measured after each render against the root's top; one whose place moved since the last render is drawn
 * from its old place back to the new one by the Web Animations API. An id is followed across a remount, so a chat that
 * goes from the loose into a group still flies there. An element inside another that moved too is left to its parent.
 */
const useFlip = (root: RefObject<HTMLElement | null>) => {
  const tops = useRef<ReadonlyMap<string, number>>(new Map());
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const base = el.getBoundingClientRect().top;
    const next = new Map<string, number>();
    const moved = new Map<HTMLElement, number>();
    for (const node of el.querySelectorAll<HTMLElement>('[data-flip]')) {
      const id = node.dataset.flip ?? '';
      const top = node.getBoundingClientRect().top - base;
      next.set(id, top);
      const was = tops.current.get(id);
      if (was !== undefined && Math.abs(was - top) > 1) moved.set(node, was - top);
    }
    tops.current = next;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [node, delta] of moved) {
      const parent = node.parentElement?.closest<HTMLElement>('[data-flip]');
      if (parent && moved.has(parent)) continue;
      if (node.hasAttribute('data-dragging')) continue;
      node.animate([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], {
        duration: DURATION_MS,
        easing: EASING,
      });
    }
  });
};

export default useFlip;
