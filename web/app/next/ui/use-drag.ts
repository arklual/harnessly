import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

// A drag by hand (spec §6: no drag-and-drop library), for the sidebar's chats and the queue's messages. The elements
// say what they are in attributes: `data-drag="<kind>"` + `data-drag-id` (+ `data-drag-label`, the ghost's words) are
// what can be picked up; `data-drop="<kind>"` + `data-drop-id` are where it can go; the owner names the kinds it knows.
// The pointer is followed on the window; what is under it is found with elementFromPoint, so a row needs no handlers of
// its own and a long list renders nothing while the drag goes. The highlight is written straight to the DOM
// (`data-drop-over`, `data-drop-edge`), the ghost moves by two CSS variables; React hears of the drag twice, when it
// starts and when it ends. A list can run along the page (`axis: 'x'`, a strip of tabs): the halves of a row are then its
// left and right, the list scrolls sideways, and a pointer in the list but between rows drops at the nearest one.

/** Which half of a row the pointer is over: the drop goes before the row or after it. */
export const EDGE = { before: 'before', after: 'after' } as const;
export type TEdge = (typeof EDGE)[keyof typeof EDGE];

export const AXIS = { x: 'x', y: 'y' } as const;
export type TAxis = (typeof AXIS)[keyof typeof AXIS];

export interface IDragSource<K extends string = string> {
  kind: K;
  id: string;
}

export interface IDropTarget<K extends string = string> {
  kind: K;
  /** What is under the pointer; absent for a place that is one as a whole (the favorites, the recent chats). */
  id?: string;
  edge?: TEdge;
}

/** A mouse picks a row up after this many pixels; a finger after it rests this long (a swipe is the list's scroll). */
const MOUSE_SLOP = 5;
const TOUCH_SLOP = 8;
const HOLD_MS = 380;
/** The list scrolls while the pointer is within this of its top or bottom edge. */
const SCROLL_ZONE = 44;
const SCROLL_STEP = 14;

const kindOf = <K extends string>(kinds: readonly K[], value: string | undefined): K | null =>
  kinds.find((kind) => kind === value) ?? null;

export interface IGhost<K extends string = string> {
  kind: K;
  label: string;
}

export interface IUseDrag<K extends string = string> {
  /** The drag in progress, null when none; use it with usePresence for the ghost's exit. */
  ghost: IGhost<K> | null;
  /** The ghost element: it follows the pointer through --gx and --gy. */
  ghostRef: (node: HTMLElement | null) => void;
}

interface IOptions<TDrag extends string, TDrop extends string, TPlan> {
  /** The element that holds the rows; it scrolls while the pointer is at its edge. */
  listRef: RefObject<HTMLElement | null>;
  dragKinds: readonly TDrag[];
  dropKinds: readonly TDrop[];
  /** The way the rows run: down the page (default) or along it. */
  axis?: TAxis;
  /** Whether a drop here is a place between rows, drawn as a line at the row's edge, and not the row as a whole. */
  lined?: (source: IDragSource<TDrag>, target: IDropTarget<TDrop>) => boolean;
  /** The words of the ghost; by default the picked element's `data-drag-label`. */
  labelOf?: (el: HTMLElement) => string;
  /** What dropping `source` on `target` asks for; null: nothing, the place is not highlighted. */
  resolve: (source: IDragSource<TDrag>, target: IDropTarget<TDrop>) => TPlan | null;
  onDrop: (plan: TPlan) => void;
  /** A finger that held a row and let go where it was, without carrying it: the place of the release. */
  onHoldRelease?: (source: IDragSource<TDrag>, point: { x: number; y: number }) => void;
}

interface ITracking<TDrag extends string, TPlan> {
  pointerId: number;
  pointerType: string;
  x0: number;
  y0: number;
  x: number;
  y: number;
  source: IDragSource<TDrag>;
  label: string;
  el: HTMLElement;
  active: boolean;
  /** The pointer went farther than a finger's wobble since it was taken. */
  moved: boolean;
  hold: number | undefined;
  plan: TPlan | null;
  box: HTMLElement | null;
  scroll: number;
  frame: number | undefined;
}

const clear = (box: HTMLElement | null) => {
  box?.removeAttribute('data-drop-over');
  box?.removeAttribute('data-drop-edge');
};

const defaultLabel = (el: HTMLElement) => el.dataset.dragLabel ?? '';

/** Picks rows of the list up with the pointer and drops them where `resolve` says they go. */
const useDrag = <TDrag extends string, TDrop extends string, TPlan>({
  listRef,
  dragKinds,
  dropKinds,
  axis = AXIS.y,
  lined,
  labelOf = defaultLabel,
  resolve,
  onDrop,
  onHoldRelease,
}: IOptions<TDrag, TDrop, TPlan>): IUseDrag<TDrag> => {
  const [ghost, setGhost] = useState<IGhost<TDrag> | null>(null);
  const node = useRef<HTMLElement | null>(null);
  const pos = useRef({ x: 0, y: 0 });
  const latest = useRef({ resolve, onDrop, onHoldRelease, lined, labelOf, dragKinds, dropKinds });
  useEffect(() => {
    latest.current = { resolve, onDrop, onHoldRelease, lined, labelOf, dragKinds, dropKinds };
  });

  const place = useCallback(() => {
    node.current?.style.setProperty('--gx', `${pos.current.x}px`);
    node.current?.style.setProperty('--gy', `${pos.current.y}px`);
  }, []);
  const ghostRef = useCallback(
    (el: HTMLElement | null) => {
      node.current = el;
      if (el) place();
    },
    [place],
  );

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let track: ITracking<TDrag, TPlan> | null = null;

    const across = axis === AXIS.x;

    // What is under the pointer; along a strip, a pointer in it but between the rows is at the nearest row.
    const dropAt = (x: number, y: number): HTMLElement | null => {
      const under = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]') ?? null;
      if (under || !across) return under;
      const box = list.getBoundingClientRect();
      if (y < box.top || y > box.bottom || x < box.left || x > box.right) return null;
      let near: HTMLElement | null = null;
      let gap = Infinity;
      for (const row of list.querySelectorAll<HTMLElement>('[data-drop]')) {
        const rect = row.getBoundingClientRect();
        const away = x < rect.left ? rect.left - x : Math.max(0, x - rect.right);
        if (away < gap) {
          gap = away;
          near = row;
        }
      }
      return near;
    };

    const hit = (t: ITracking<TDrag, TPlan>) => {
      const el = dropAt(t.x, t.y);
      let box: HTMLElement | null = null;
      let plan: TPlan | null = null;
      const kind = kindOf(latest.current.dropKinds, el?.dataset.drop);
      if (el && kind && list.contains(el)) {
        const rect = el.getBoundingClientRect();
        const before = across ? t.x < rect.left + rect.width / 2 : t.y < rect.top + rect.height / 2;
        const edge = before ? EDGE.before : EDGE.after;
        const target: IDropTarget<TDrop> = { kind, id: el.dataset.dropId, edge };
        plan = latest.current.resolve(t.source, target);
        if (plan) {
          box = el.dataset.dropBox === 'parent' ? el.parentElement : el;
          const line = latest.current.lined?.(t.source, target) ? edge : null;
          if (box !== t.box) clear(t.box);
          box?.setAttribute('data-drop-over', 'true');
          if (line) box?.setAttribute('data-drop-edge', line);
          else box?.removeAttribute('data-drop-edge');
        }
      }
      if (!plan) clear(t.box);
      t.plan = plan;
      t.box = plan ? box : null;
    };

    const autoscroll = (t: ITracking<TDrag, TPlan>) => {
      // A list that does not scroll has nothing to wait for at its edges.
      const room = across ? list.scrollWidth > list.clientWidth : list.scrollHeight > list.clientHeight;
      if (!room) {
        t.scroll = 0;
        return;
      }
      const rect = list.getBoundingClientRect();
      const at = across ? t.x : t.y;
      const start = across ? rect.left : rect.top;
      const finish = across ? rect.right : rect.bottom;
      let speed = 0;
      if (at < start + SCROLL_ZONE)
        speed = -SCROLL_STEP * Math.min(1, (start + SCROLL_ZONE - at) / SCROLL_ZONE);
      else if (at > finish - SCROLL_ZONE)
        speed = SCROLL_STEP * Math.min(1, (at - (finish - SCROLL_ZONE)) / SCROLL_ZONE);
      t.scroll = speed;
      if (speed !== 0 && t.frame === undefined) {
        const step = () => {
          if (!track?.active || track.scroll === 0) {
            if (track) track.frame = undefined;
            return;
          }
          if (across) list.scrollLeft += track.scroll;
          else list.scrollTop += track.scroll;
          hit(track);
          track.frame = requestAnimationFrame(step);
        };
        t.frame = requestAnimationFrame(step);
      }
    };

    const keepFromScrolling = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    const noMenu = (event: Event) => event.preventDefault();
    const eatClick = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };

    const end = (drop: boolean) => {
      const t = track;
      track = null;
      if (!t) return;
      window.clearTimeout(t.hold);
      if (t.frame !== undefined) cancelAnimationFrame(t.frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', lost);
      if (!t.active) return;
      try {
        t.el.releasePointerCapture(t.pointerId);
      } catch {
        // The pointer is gone already (a cancel, or the element left the page).
      }
      document.removeEventListener('touchmove', keepFromScrolling);
      document.removeEventListener('contextmenu', noMenu);
      clear(t.box);
      t.el.removeAttribute('data-dragging');
      list.removeAttribute('data-dragging');
      // The click that ends a drag on a row is not a click on it.
      window.addEventListener('click', eatClick, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', eatClick, { capture: true }), 0);
      setGhost(null);
      if (!drop) return;
      if (t.pointerType === 'touch' && !t.moved && latest.current.onHoldRelease)
        latest.current.onHoldRelease(t.source, { x: t.x, y: t.y });
      else if (t.plan) latest.current.onDrop(t.plan);
    };

    const activate = (t: ITracking<TDrag, TPlan>) => {
      t.active = true;
      window.clearTimeout(t.hold);
      t.el.setAttribute('data-dragging', 'true');
      list.setAttribute('data-dragging', t.source.kind);
      document.addEventListener('touchmove', keepFromScrolling, { passive: false });
      document.addEventListener('contextmenu', noMenu);
      pos.current = { x: t.x, y: t.y };
      place();
      setGhost({ kind: t.source.kind, label: t.label });
      if (t.pointerType === 'touch') navigator.vibrate?.(8);
      // The element keeps the pointer's events, so a pointer that leaves the window still ends the drag here.
      try {
        t.el.setPointerCapture(t.pointerId);
      } catch {
        // A pointer that is already gone has nothing to capture.
      }
      hit(t);
    };

    function move(event: PointerEvent) {
      const t = track;
      if (!t || event.pointerId !== t.pointerId) return;
      t.x = event.clientX;
      t.y = event.clientY;
      if (!t.active) {
        const far = Math.hypot(t.x - t.x0, t.y - t.y0);
        if (t.pointerType === 'touch' && far > TOUCH_SLOP) end(false);
        else if (t.pointerType !== 'touch' && far >= MOUSE_SLOP) activate(t);
        return;
      }
      if (!t.moved && Math.hypot(t.x - t.x0, t.y - t.y0) > TOUCH_SLOP) t.moved = true;
      pos.current = { x: t.x, y: t.y };
      place();
      hit(t);
      autoscroll(t);
    }
    function up(event: PointerEvent) {
      if (track && event.pointerId === track.pointerId) end(true);
    }
    function cancel(event: PointerEvent) {
      if (track && event.pointerId === track.pointerId) end(false);
    }
    // The window lost the pointer (another window, a dialog of the system): nothing stays picked up.
    function lost() {
      end(false);
    }
    function key(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !track?.active) return;
      event.stopPropagation();
      end(false);
    }

    const down = (event: PointerEvent) => {
      if (track || (event.pointerType === 'mouse' && event.button !== 0)) return;
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, [data-nodrag]')) return;
      const el = target.closest<HTMLElement>('[data-drag]');
      const kind = kindOf(latest.current.dragKinds, el?.dataset.drag);
      const id = el?.dataset.dragId;
      if (!el || !kind || !id || !list.contains(el)) return;
      const t: ITracking<TDrag, TPlan> = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        x0: event.clientX,
        y0: event.clientY,
        x: event.clientX,
        y: event.clientY,
        source: { kind, id },
        label: latest.current.labelOf(el),
        el,
        active: false,
        moved: false,
        hold: undefined,
        plan: null,
        box: null,
        scroll: 0,
        frame: undefined,
      };
      track = t;
      if (event.pointerType === 'touch') t.hold = window.setTimeout(() => activate(t), HOLD_MS);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', key, true);
      window.addEventListener('blur', lost);
    };

    list.addEventListener('pointerdown', down);
    return () => {
      list.removeEventListener('pointerdown', down);
      end(false);
    };
  }, [listRef, place, axis]);

  return { ghost, ghostRef };
};

export default useDrag;
