import { useLayoutEffect, useRef, type RefObject } from 'react';
import { PHONE_QUERY } from '@/next/features/shell/gestures';
import { SIDE_MOTION_EASING, SIDE_MOTION_MS } from '@/next/features/shell/use-side-motion';

/** The phone's sheet leaves by its own CSS motion (styles/shell.css), this long. */
const SHEET_EXIT_MS = 300;

/** The chat's column: the chat block and the pane stand in it side by side. */
const COLUMN = '.hx-main';
const CARD = '.hx-chatcard';
const BODY = '.hx-main__body';
/** What hangs on the chat block's right edge (the header's buttons that stay, the column at the top right) goes with it. */
const GLUE_END = '.hx-header__end, .hx-side';

const px = (value: string): number => Number.parseFloat(value) || 0;

const reduced = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = (): boolean => matchMedia(PHONE_QUERY).matches;

/** How long the pane stays mounted once it is closed: as long as its way out. */
export const paneExitMs = (): number => {
  if (phone()) return SHEET_EXIT_MS;
  return reduced() ? 0 : SIDE_MOTION_MS;
};

/** How far the pane is now from where the layout put it (the running slide's frame, 0 at rest). */
const transformShift = (el: HTMLElement): number => {
  const transform = getComputedStyle(el).transform;
  if (!transform || transform === 'none') return 0;
  return new DOMMatrixReadOnly(transform).m41;
};

/** The column's `--pane-w` is a clamp() of container units: its length is whatever an element sized by it measures. */
const paneWidth = (column: HTMLElement): number => {
  const probe = document.createElement('div');
  probe.style.setProperty('position', 'absolute');
  probe.style.setProperty('visibility', 'hidden');
  probe.style.setProperty('width', 'var(--pane-w)');
  column.append(probe);
  const width = probe.offsetWidth;
  probe.remove();
  return width;
};

/** Where the chat block's width starts: from the pane's absence or presence, or from where a slide has got to. */
const startWidth = (open: boolean, sliding: boolean, now: number, whole: number, narrow: number): number => {
  if (sliding) return now;
  return open ? whole : narrow;
};

/**
 * The right pane opens and closes beside the chat block on the compositor, as the sidebar does (use-side-motion.ts):
 * same 460 ms, same curve. The column takes the new layout at once (the chat block with its margin for the pane, or
 * without), so the chat is laid out once, at its final width. The chat block's width then goes from the old to the
 * new while its contents keep the final width and slide the half of the difference, as they are centred, and what
 * hangs on its right edge slides the whole of it; the pane block travels by transform from the chat block's edge, so
 * the gap between them is the same on every frame. A toggle in the middle of a slide starts from where the parts are
 * now. The phone's sheet (own motion) and reduced motion skip it.
 */
const usePaneMotion = (pane: RefObject<HTMLElement | null>, open: boolean): void => {
  const previous = useRef(open);
  const running = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    if (previous.current === open) return;
    previous.current = open;
    const paneEl = pane.current;
    const column = paneEl?.closest<HTMLElement>(COLUMN);
    const card = column?.querySelector<HTMLElement>(CARD);
    const body = card?.querySelector<HTMLElement>(BODY);
    if (!paneEl || !column || !card || !body) return;
    const slidingBefore = running.current.some((animation) => animation.playState === 'running');
    const paneFrom = transformShift(paneEl);
    const cardNow = card.getBoundingClientRect().width;
    for (const animation of running.current) animation.cancel();
    running.current = [];
    if (phone() || reduced()) return;
    const gap = px(getComputedStyle(column).getPropertyValue('--hx-block-gap'));
    const away = paneEl.offsetWidth + gap;
    // The chat block's width with and without the pane: the column minus the pane and the gap, or the whole column.
    const whole = column.clientWidth;
    const narrow = whole - paneWidth(column) - gap;
    const final = open ? narrow : whole;
    const start = startWidth(open, slidingBefore, cardNow, whole, narrow);
    const timing: KeyframeAnimationOptions = { duration: SIDE_MOTION_MS, easing: SIDE_MOTION_EASING };
    // Contents stay at the final width. Centred, they stand half of the difference off at the start; what hangs on the
    // right edge is carried by the body, and by the same again to keep up with the edge.
    const carried = start - final;
    const slide = (el: HTMLElement, share: number) =>
      el.animate([{ translate: `${carried * share}px 0` }, { translate: '0px 0' }], timing);
    const parts = Array.from(body.querySelectorAll<HTMLElement>(GLUE_END), (el) => slide(el, 0.5));
    const cardSlide = card.animate(
      [
        { flex: '0 0 auto', width: `${start}px` },
        { flex: '0 0 auto', width: `${final}px` },
      ],
      timing,
    );
    const bodySlide = body.animate(
      [
        { width: `${final}px`, translate: `${carried / 2}px 0` },
        { width: `${final}px`, translate: '0px 0' },
      ],
      timing,
    );
    const paneStart = open && !slidingBefore ? away : paneFrom;
    const paneSlide = paneEl.animate(
      [{ transform: `translateX(${paneStart}px)` }, { transform: `translateX(${open ? 0 : away}px)` }],
      { ...timing, fill: open ? 'none' : 'forwards' },
    );
    // Kept after they end: the exit holds the pane out of the column (fill) until the next toggle cancels it.
    running.current = [cardSlide, bodySlide, paneSlide, ...parts];
  }, [open, pane]);

  useLayoutEffect(
    () => () => {
      for (const animation of running.current) animation.cancel();
      running.current = [];
    },
    [],
  );
};

export default usePaneMotion;

/**
 * «Во всю ширину» and back: the pane's width goes from where it was to where it is on the same 460 ms and curve as its
 * opening, and what is in it is laid out once, at the wider of the two widths, behind the pane's edge (a terminal or a
 * page is not asked to refit on every frame). The chat is not touched: its columns follow the pane's own width, which
 * a maximised pane covers rather than narrows, so the reader's place stays. A toggle in the middle starts from the
 * width the pane has then. The phone and reduced motion skip it.
 */
export const usePaneMax = (pane: RefObject<HTMLElement | null>, maxed: boolean, mounted: boolean): void => {
  const previous = useRef(maxed);
  const laidOut = useRef(0);
  const running = useRef<Animation | null>(null);

  // The width the layout last gave the pane: where a slide starts from, as the layout is already the new one by then.
  useLayoutEffect(() => {
    const el = pane.current;
    if (!mounted || !el || typeof ResizeObserver === 'undefined') return;
    laidOut.current = el.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      if (!running.current) laidOut.current = el.getBoundingClientRect().width;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [pane, mounted]);

  useLayoutEffect(() => {
    if (previous.current === maxed) return;
    previous.current = maxed;
    const el = pane.current;
    if (!el) return;
    const sliding = running.current !== null;
    // A slide in progress holds the pane at its frame: that is where the next one starts.
    const from = sliding ? el.getBoundingClientRect().width : laidOut.current;
    running.current?.cancel();
    running.current = null;
    el.removeAttribute('data-resizing');
    if (phone() || reduced() || from === 0) return;
    const to = el.getBoundingClientRect().width;
    if (Math.abs(from - to) < 1) return;
    el.style.setProperty('--hx-inner-w', `${Math.max(from, to)}px`);
    el.setAttribute('data-resizing', 'true');
    const slide = el.animate([{ width: `${from}px` }, { width: `${to}px` }], {
      duration: SIDE_MOTION_MS,
      easing: SIDE_MOTION_EASING,
    });
    running.current = slide;
    void slide.finished.then(
      () => {
        if (running.current !== slide) return;
        running.current = null;
        el.removeAttribute('data-resizing');
        laidOut.current = to;
      },
      () => undefined,
    );
  }, [maxed, pane]);

  useLayoutEffect(
    () => () => {
      running.current?.cancel();
      running.current = null;
    },
    [],
  );
};
