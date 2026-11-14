// The field morphs from one screen to the next (HRN-1362): a chat, Settings, Sinopia's start — the same field moves and
// changes its size instead of one leaving and another coming. A route change runs inside a view transition, and the
// field of the main area, one on each side of it, carries the transition's name; the pane's own fields do not.
import { flushSync } from 'react-dom';
import { setRouteTransition } from '@/platform/router';

const NAME = 'hx-field';
/** A field that is not the screen's own: the right pane, a card in the feed, a design's island over its site. */
const NOT_MAIN = '.hx-pane, [data-reply], .hx-island, .hx-sidedock';

const mainField = (): HTMLElement | null => {
  for (const el of document.querySelectorAll<HTMLElement>('.hx-dock .hx-composer')) {
    if (!el.closest(NOT_MAIN) && el.getClientRects().length > 0) return el;
  }
  return null;
};

const mark = (el: HTMLElement | null) => {
  el?.style.setProperty('view-transition-name', NAME);
  return el;
};
const unmark = (el: HTMLElement | null) => el?.style.removeProperty('view-transition-name');

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const installFieldMorph = () => {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') return;
  setRouteTransition((update) => {
    const from = mainField();
    if (!from || still()) {
      update();
      return;
    }
    mark(from);
    let to: HTMLElement | null = null;
    const done = document.startViewTransition(() => {
      unmark(from);
      flushSync(update);
      to = mark(mainField());
    });
    void done.finished.finally(() => unmark(to));
  });
};
