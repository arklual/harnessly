// The strip of tabs over the main window, as a browser draws it: the active tab is the window's own colour and runs
// into it; the others are quiet until hovered. A tab is pressed to switch (on the press, not the release), dragged
// along the strip to another place, closed by its × or the middle button. Crowded, the tabs narrow, then the strip
// scrolls sideways. A tab that comes in or goes out has its motion (tabs.css).
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import Icon from '@/next/ui/icon';
import { useLeavingList } from '@/next/ui/presence';
import { t } from '@/next/i18n';

/** A tab's exit, as long as hx-gtab-out in tabs.css. */
const TAB_EXIT_MS = 180;
/** A press that moves farther than this is a drag, not a switch. */
const DRAG_SLOP_PX = 4;

export interface IStripTab {
  id: string;
  title: string;
  icon: string;
  /** The icon turns (an agent at work in the chat). */
  busy: boolean;
  /** Something waits for the person there (a question, a permission). */
  attention: boolean;
}

export interface ITabStripProps {
  tabs: readonly IStripTab[];
  active: string;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  onMove: (id: string, index: number) => void;
}

interface IDrag {
  id: string;
  pointer: number;
  startX: number;
  /** Where in the tab it was taken, in the strip's own coordinates. */
  grab: number;
  moved: boolean;
}

const TabStrip = ({ tabs, active, onActivate, onClose, onNew, onMove }: ITabStripProps) => {
  const listRef = useRef<HTMLDivElement>(null);
  const drag = useRef<IDrag | null>(null);
  const shown = useLeavingList(tabs, (tab) => tab.id, TAB_EXIT_MS);
  const order = useRef(tabs);
  useLayoutEffect(() => {
    order.current = tabs;
  });

  // The active tab is kept in view when the strip scrolls.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(active)}"]`);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [active, tabs.length]);

  const stripX = (clientX: number) => {
    const list = listRef.current;
    if (!list) return clientX;
    return clientX - list.getBoundingClientRect().left + list.scrollLeft;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>, id: string) => {
    if (event.button !== 0 || (event.target as Element).closest('.hx-gtab__x')) return;
    onActivate(id);
    const el = event.currentTarget;
    drag.current = {
      id,
      pointer: event.pointerId,
      startX: event.clientX,
      grab: stripX(event.clientX) - el.offsetLeft,
      moved: false,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    const el = event.currentTarget;
    if (!current || current.pointer !== event.pointerId) return;
    if (!current.moved) {
      if (Math.abs(event.clientX - current.startX) < DRAG_SLOP_PX) return;
      current.moved = true;
      el.setPointerCapture(event.pointerId);
      el.setAttribute('data-drag', 'true');
    }
    const left = stripX(event.clientX) - current.grab;
    // The place under the dragged tab's middle: the tabs whose middle is to the left of it come before.
    const middle = left + el.offsetWidth / 2;
    const others = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-tab]') ?? []).filter(
      (other) => other !== el && other.dataset.state !== 'closing',
    );
    const index = others.filter((other) => other.offsetLeft + other.offsetWidth / 2 < middle).length;
    const at = order.current.findIndex((tab) => tab.id === current.id);
    if (index !== at) onMove(current.id, index);
    // After a move React has put the tab in its new place; the shift is from wherever its place is now.
    requestAnimationFrame(() =>
      el.style.setProperty('--dx', `${stripX(event.clientX) - current.grab - el.offsetLeft}px`),
    );
    el.style.setProperty('--dx', `${left - el.offsetLeft}px`);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    const el = event.currentTarget;
    el.removeAttribute('data-drag');
    el.style.setProperty('--dx', '0px');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, id: string) => {
    const at = tabs.findIndex((tab) => tab.id === id);
    let next: IStripTab | undefined;
    if (event.key === 'ArrowRight') next = tabs[at + 1];
    else if (event.key === 'ArrowLeft') next = tabs[at - 1];
    else if (event.key === 'Home') next = tabs[0];
    else if (event.key === 'End') next = tabs[tabs.length - 1];
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate(id);
      return;
    } else if (event.key === 'Delete') {
      event.preventDefault();
      onClose(id);
      return;
    }
    if (!next) return;
    event.preventDefault();
    onActivate(next.id);
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(next.id)}"]`)?.focus();
  };

  return (
    <div className="hx-gtabs" data-nogesture>
      <div ref={listRef} className="hx-gtabs__list" role="tablist" aria-label={t('next.tabs.label')}>
        {shown.map(({ item: tab, leaving }) => {
          const selected = tab.id === active && !leaving;
          return (
            <div
              key={tab.id}
              className="hx-gtab"
              role="tab"
              data-tab={tab.id}
              data-state={leaving ? 'closing' : undefined}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onPointerDown={(event) => onPointerDown(event, tab.id)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onMouseDown={(event) => {
                // The middle button would start the browser's autoscroll.
                if (event.button === 1) event.preventDefault();
              }}
              onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                onClose(tab.id);
              }}
              onKeyDown={(event) => onKeyDown(event, tab.id)}
            >
              <Icon
                name={tab.icon}
                size="sm"
                className={tab.busy ? 'hx-gtab__ic hx-gtab__ic--busy' : 'hx-gtab__ic'}
              />
              {tab.attention && <span className="hx-gtab__dot" aria-hidden="true" />}
              <span className="hx-gtab__name">{tab.title}</span>
              <button
                type="button"
                className="hx-gtab__x"
                tabIndex={-1}
                aria-label={t('next.tabs.close')}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.id);
                }}
              >
                <Icon name="x" size="sm" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="hx-gtabs__add hx-tipped"
        aria-label={t('next.tabs.new')}
        onClick={onNew}
      >
        <Icon name="plus" size="sm" />
        <span className="hx-tip" data-pos="below">
          {t('next.tabs.new')}
          <kbd>⌘T</kbd>
        </span>
      </button>
    </div>
  );
};

export default TabStrip;
