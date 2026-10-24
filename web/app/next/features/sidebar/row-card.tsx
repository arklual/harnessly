// The card that opens beside a chat row of the sidebar when the mouse rests on it: the chat's recap (or the last words
// of its turn) and how long ago, for a chat that works, waits for the person or finished what they have not read; for
// a quiet row whose title is cut, the title. One card for the whole list: it follows the pointer from row to row,
// stands to the right of the sidebar so it never covers the row, and goes on scroll, click or when the pointer leaves.
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { chatStatusOf, STATUS_LOOK } from '@/next/features/sidebar/status';
import { CHAT_STATUS } from '@/next/features/sidebar/types';
import { formatAgo } from '@/next/i18n/format';
import { t } from '@/next/i18n';
import type { ConvId } from '@/next/protocol/v2';
import { useConversation } from '@/next/stores/conversations';
import Icon from '@/next/ui/icon';
import { usePortalContainer } from '@/next/ui/portal';
import { usePresence } from '@/next/ui/presence';
import '@/next/styles/row-card.css';

const OPEN_DELAY_MS = 380;
const CLOSE_DELAY_MS = 120;
const EXIT_MS = 180;
const GAP = 10;
const EDGE = 8;

interface ITarget {
  id: ConvId;
  /** The row's top and the sidebar's right edge, in the window. */
  top: number;
  left: number;
  /** When the card was asked for: the ages on it are counted from here. */
  now: number;
}

const HOVERABLE = '(hover: hover) and (pointer: fine)';

/** The row under the pointer, and whether a card has anything to say about it. */
const rowOf = (el: EventTarget | null): HTMLElement | null =>
  el instanceof Element ? el.closest<HTMLElement>('.hx-item[data-chat]') : null;

const titleIsCut = (row: HTMLElement): boolean => {
  const title = row.querySelector<HTMLElement>('.hx-item__title');
  return title !== null && title.scrollWidth > title.clientWidth;
};

const eligible = (row: HTMLElement): boolean => {
  if (row.dataset.busy || row.dataset.menu || row.querySelector('.hx-item__rename')) return false;
  return row.dataset.status !== CHAT_STATUS.none || titleIsCut(row);
};

interface ICardProps {
  target: ITarget | null;
}

const RowCard = ({ target }: ICardProps) => {
  const container = usePortalContainer();
  const { value, state } = usePresence(target, EXIT_MS);
  const record = useConversation(value?.id ?? null);
  const ref = useRef<HTMLDivElement>(null);
  const placed = useRef(false);

  const x = value?.left ?? 0;
  const y = value?.top ?? 0;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      placed.current = false;
      return;
    }
    const top = Math.max(EDGE, Math.min(y, window.innerHeight - el.offsetHeight - EDGE));
    // The card glides from row to row, but does not fly in from a corner when it first opens.
    el.dataset.glide = String(placed.current);
    el.style.setProperty('--x', `${x}px`);
    el.style.setProperty('--y', `${top}px`);
    placed.current = true;
  }, [x, y, value, record]);

  const host = container?.current;
  if (!value || !record || !host) return null;

  const status = chatStatusOf(record, true);
  const look = status === CHAT_STATUS.none ? null : STATUS_LOOK[status];
  const text = record.recap?.text ?? record.lastTurn?.snippet ?? '';
  const at = record.recap
    ? record.recap.at
    : (record.lastTurn?.endedAt ?? record.lastTurn?.startedAt ?? null);
  const title = record.title || t('next.shellData.untitled');

  return createPortal(
    <div ref={ref} className="hx-rowcard" data-state={state} role="tooltip">
      <div className="hx-rowcard__box">
        <div className="hx-rowcard__title">{title}</div>
        {look && (
          <div className="hx-rowcard__meta" data-status={status}>
            <Icon name={look.icon} size="sm" className="hx-rowcard__ico" />
            <span>{look.label}</span>
            {at !== null && <span className="hx-rowcard__time">{formatAgo(at, value.now)}</span>}
          </div>
        )}
        {look && text && <p className="hx-rowcard__text">{text}</p>}
      </div>
    </div>,
    host,
  );
};

/** Handlers for the sidebar's element and the card to draw once; hovering a row renders only on the card's change. */
const useRowCard = () => {
  const [target, setTarget] = useState<ITarget | null>(null);
  const open = useRef<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const stop = () => clearTimeout(timer.current);
  const close = () => {
    stop();
    open.current = null;
    setTarget(null);
  };
  const closeSoon = () => {
    stop();
    timer.current = setTimeout(close, CLOSE_DELAY_MS);
  };

  const show = (row: HTMLElement) => {
    const side = row.closest('aside')?.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    open.current = row;
    setTarget({
      id: row.dataset.chat as ConvId,
      top: box.top - 8,
      left: (side?.right ?? box.right) + GAP,
      now: Date.now(),
    });
  };

  const onMouseOver = (event: MouseEvent<HTMLElement>) => {
    if (!window.matchMedia(HOVERABLE).matches) return;
    const row = rowOf(event.target);
    if (!row || !eligible(row)) {
      if (open.current) closeSoon();
      else stop();
      return;
    }
    if (row === open.current) {
      stop();
      return;
    }
    stop();
    if (open.current) show(row);
    else timer.current = setTimeout(() => show(row), OPEN_DELAY_MS);
  };

  return {
    handlers: {
      onMouseOver,
      onMouseLeave: close,
      onMouseDown: close,
      onScrollCapture: close,
    },
    card: <RowCard target={target} />,
  };
};

export default useRowCard;
