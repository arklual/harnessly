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

/** The transition under way: a route change while it runs goes without one (HRN-1402). */
let running: ViewTransition | null = null;
const quiet = () => undefined;

export const installFieldMorph = () => {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') return;
  setRouteTransition((update) => {
    const from = mainField();
    // A second transition skips the first («Transition was skipped», unhandled), and each takes a snapshot of the page and
    // a synchronous render: a route change while one runs just happens.
    if (!from || still() || running !== null) {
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
    running = done;
    // A transition the browser skipped rejects these: not an error of the page.
    done.ready.catch(quiet);
    done.updateCallbackDone.catch(quiet);
    void done.finished.catch(quiet).finally(() => {
      unmark(to);
      if (running === done) running = null;
    });
  });
};
