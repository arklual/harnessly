// The conversation: the feed of turns over the dock (questions, queue, composer). It opens at the bottom and stays
// there while the person reads the bottom, even as a turn grows or the dock above the field does (the design's
// --dock-pad); scrolled away it shows «To new». Older turns load when the top comes near, and the turn the person
// looks at stays where it was. Long feeds draw only the turns around the viewport (feed-window.ts).
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  coversWindow,
  ESTIMATED_TURN_PX,
  feedWindow,
  OVERSCAN,
  VIRTUAL_FROM,
  type IFeedWindow,
} from '@/next/features/chat/feed-window';
import { shortModelName } from '@/next/features/composer/agents';
import { RefContext, type IRefContext } from '@/next/features/chat/ref-chip';
import NowBlock from '@/next/features/chat/now';
import WaitingLine from '@/next/features/chat/waiting';
import TurnView, { type ITurnHandlers } from '@/next/features/chat/turn';
import type { FeedDensity, FeedItem, Ms, RefInfo, RefKind } from '@/next/features/chat/types';
import ModelSwitchRow from '@/next/features/chat/model-switch';
import UserMessage from '@/next/features/chat/user-message';
import type { BackgroundTask } from '@/next/protocol/v2';
import Icon from '@/next/ui/icon';
import LoadFailed, { LOAD_FAILED_SIZE } from '@/next/ui/load-failed';
import { Skeleton, useDelayed } from '@/next/ui/skeleton';
import { t } from '@/next/i18n';
import '@/next/styles/ui.css';
import '@/next/styles/chat.css';

/** Within this many px of the bottom the person reads the bottom. */
const BOTTOM_SLACK_PX = 32;
/** Older turns start loading this far from the top, so they are there before the person reaches it. */
const OLDER_AHEAD_PX = 800;

/** Measured heights of drawn turns, by key: what the spacers of a windowed feed are made of. */
class HeightCache {
  private heights = new Map<string, number>();
  get(key: string): number | undefined {
    return this.heights.get(key);
  }
  set(key: string, height: number): boolean {
    if (this.heights.get(key) === height) return false;
    this.heights.set(key, height);
    return true;
  }
  view(): ReadonlyMap<string, number> {
    return this.heights;
  }
}

type THandlers = Omit<ITurnHandlers, 'onToggle'>;

export interface IFeedProps extends THandlers {
  /** The turns and outgoing messages, oldest first; null while the conversation loads. */
  items: FeedItem[] | null;
  /** The first load failed: the feed says so and offers to try again. */
  failed?: boolean;
  /** Why it did not load, in words. */
  failedReason?: string | null;
  onRetryLoad?: () => void;
  hasOlder: boolean;
  loadingOlder: boolean;
  /** The last page of older turns did not come: the top says why and offers to try again, nothing asks it by scroll. */
  olderFailed?: string | null;
  onLoadOlder: () => void;
  density: FeedDensity;
  offline: boolean;
  /** Turns and messages newer than this come in with an animation; history that loads does not. */
  enterAfter: Ms;
  machineName: string;
  /** Since when the agent works, by its state; null when it does not. Shown at the bottom while no live turn is. */
  workingSince?: Ms | null;
  /** The agent is done talking and waits for this many background agents; a tap shows them. Shown in place of the timer. */
  waiting?: { agents: readonly BackgroundTask[]; onOpen: () => void } | null;
  refs?: Readonly<Record<string, RefInfo>>;
  /** A model's id as people say it, for the lines of changed models. */
  modelLabel?: (id: string) => string;
  onOpenRef?: (kind: RefKind, label: string, href: string | null) => void;
  /** The chat the chips ask where a merge request opens; without it they ask nothing. */
  /** What stands over the bottom of the feed: questions, queue, composer. */
  dock?: ReactNode;
}

const FeedSkeleton = () =>
  useDelayed(true) ? (
    <div className="hx-chatsk" role="status" aria-label={t('next.feed.loading')}>
      <Skeleton className="hx-chatsk__user" />
      <div className="hx-chatsk__agent">
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </div>
      <Skeleton className="hx-chatsk__turn" />
      <span className="hx-sk hx-chatsk__user" data-short="true" aria-hidden="true" />
      <div className="hx-chatsk__agent">
        <Skeleton />
        <Skeleton />
      </div>
    </div>
  ) : null;

/**
 * A turn that one of the person's messages started keeps that message's row: the bubble that went out becomes the
 * turn's prompt in place, with no row leaving and another coming in.
 */
const rowKey = (item: FeedItem): string =>
  item.kind === 'turn' && item.prompt?.clientId ? item.prompt.clientId : item.key;

interface IRowProps {
  item: FeedItem;
  open: boolean;
  enter: boolean;
  offline: boolean;
  machineName: string;
  handlers: ITurnHandlers;
  modelLabel: (id: string) => string;
  measure: (element: HTMLDivElement | null) => void;
}

const Row = memo(({ item, open, enter, offline, machineName, handlers, modelLabel, measure }: IRowProps) => (
  <div ref={measure} className="hx-turnwrap" data-key={item.key} data-enter={enter || undefined}>
    {item.kind === 'switch' && <ModelSwitchRow item={item} label={modelLabel} />}
    {/* The bubble is the same element going out and as the turn's prompt: it settles in place. */}
    {item.kind === 'outgoing' ? (
      <UserMessage
        text={item.message.text}
        attachments={item.message.attachments}
        outgoing={item.message}
        offline={offline}
        onRetry={handlers.onRetryMessage}
        onResend={handlers.onResendMessage}
        onDelete={handlers.onDeleteMessage}
      />
    ) : (
      item.kind === 'turn' &&
      item.prompt && (
        <UserMessage
          text={item.prompt.text}
          attachments={item.prompt.attachments}
          outgoing={null}
          offline={offline}
          onRetry={handlers.onRetryMessage}
          onResend={handlers.onResendMessage}
          onDelete={handlers.onDeleteMessage}
        />
      )
    )}
    {item.kind === 'turn' && (
      <TurnView item={item} open={open} machineName={machineName} handlers={handlers} />
    )}
  </div>
));

/** Room for the turns a long feed does not draw; its height is geometry, set on the element like a gesture's. */
const Spacer = ({ px }: { px: number }) => (
  <div
    className="hx-feed__spacer"
    aria-hidden="true"
    ref={(element) => element?.style.setProperty('--hx-spacer', `${Math.round(px)}px`)}
  />
);

const startOf = (item: FeedItem): Ms => {
  if (item.kind === 'turn') return item.turn.startedAt;
  if (item.kind === 'switch') return item.at;
  return item.message.createdAt;
};

const isNew = (item: FeedItem, after: Ms): boolean => startOf(item) > after;

/** The drawn range by keys, so turns that load above do not shift what is drawn; null: everything. */
interface IKeyWindow {
  startKey: string;
  /** null: up to the newest turn, so new turns join the drawn range. */
  endKey: string | null;
}

const Feed = (props: IFeedProps) => {
  const {
    items,
    failed = false,
    failedReason = null,
    onRetryLoad,
    hasOlder,
    loadingOlder,
    density,
    offline,
    enterAfter,
    machineName,
    workingSince = null,
    waiting = null,
    modelLabel = shortModelName,
  } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [heights] = useState(() => new HeightCache());
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const [range, setRange] = useState<IKeyWindow | null>(null);
  const [away, setAway] = useState(false);
  const atBottom = useRef(true);
  const lastScrollHeight = useRef(0);
  const firstKey = useRef<string | null>(null);
  const latest = useRef(props);
  const frame = useRef(0);

  useLayoutEffect(() => {
    latest.current = props;
  });

  const keys = useMemo(() => (items ?? []).map((item) => item.key), [items]);
  const virtual = keys.length >= VIRTUAL_FROM;

  // The drawn slice: indices from the key range, spacers from the measured heights of what is not drawn.
  let win: Pick<IFeedWindow, 'start' | 'end' | 'top' | 'bottom'> = {
    start: 0,
    end: keys.length,
    top: 0,
    bottom: 0,
  };
  if (virtual && range) {
    const start = Math.max(0, keys.indexOf(range.startKey));
    const endIndex = range.endKey === null ? keys.length : keys.indexOf(range.endKey) + 1;
    const end = endIndex <= start ? keys.length : endIndex;
    const view = heights.view();
    let top = 0;
    for (let index = 0; index < start; index += 1) top += view.get(keys[index]) ?? ESTIMATED_TURN_PX;
    let bottom = 0;
    for (let index = end; index < keys.length; index += 1)
      bottom += view.get(keys[index]) ?? ESTIMATED_TURN_PX;
    win = { start, end, top, bottom };
  } else if (virtual) {
    win = { start: Math.max(0, keys.length - OVERSCAN * 2), end: keys.length, top: 0, bottom: 0 };
    const view = heights.view();
    for (let index = 0; index < win.start; index += 1) win.top += view.get(keys[index]) ?? ESTIMATED_TURN_PX;
  }

  const stick = useCallback(() => {
    const scroller = scrollerRef.current;
    if (scroller && atBottom.current) scroller.scrollTop = scroller.scrollHeight;
  }, []);

  /** Re-reads which turns to draw for the scroll position; renders only when the viewport nears the drawn edge. */
  const rewindow = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const scroller = scrollerRef.current;
      const list = (latest.current.items ?? []).map((item) => item.key);
      if (!scroller || list.length < VIRTUAL_FROM) return;
      const next = feedWindow(list, heights.view(), scroller.scrollTop, scroller.clientHeight);
      const nextRange: IKeyWindow = {
        startKey: list[next.start],
        endKey: next.end >= list.length ? null : list[next.end - 1],
      };
      // A transition: the new turns render in slices between frames; they are RESERVE turns away from the viewport.
      startTransition(() =>
        setRange((current) => {
          if (current) {
            const start = list.indexOf(current.startKey);
            const end = current.endKey === null ? list.length : list.indexOf(current.endKey) + 1;
            if (start >= 0 && end > start && coversWindow(start, end, next, list.length)) return current;
          }
          return nextRange;
        }),
      );
    });
  }, [heights]);

  // Turns drawn for the first time above the viewport take their real height in place of the spacer's estimate; the
  // difference goes to the scroll position, so what the reader sees stays put (Safari has no scroll anchoring).
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || atBottom.current) return;
    const top = scroller.getBoundingClientRect().top;
    let delta = 0;
    for (const row of scroller.querySelectorAll<HTMLElement>('.hx-turnwrap')) {
      const key = row.dataset.key ?? '';
      if (heights.get(key) !== undefined) continue;
      const rect = row.getBoundingClientRect();
      if (rect.top >= top) break;
      heights.set(key, rect.height);
      delta += rect.height - ESTIMATED_TURN_PX;
    }
    if (Math.abs(delta) >= 1) scroller.scrollTop += delta;
  }, [range, heights]);

  // One observer measures every drawn turn and the dock; a change keeps the bottom in view when it was. Made on first
  // use, outside render (refs are read in its callback).
  const observerRef = useRef<ResizeObserver | null>(null);
  const observe = useCallback(
    (element: Element): (() => void) => {
      if (typeof ResizeObserver === 'undefined') return () => {};
      observerRef.current ??= new ResizeObserver((entries) => {
        const scroller = scrollerRef.current;
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          const height = entry.borderBoxSize?.[0]?.blockSize ?? target.offsetHeight;
          if (target === dockRef.current) {
            scroller?.style.setProperty('--dock-pad', `${Math.ceil(height) + 24}px`);
            continue;
          }
          const key = target.dataset.key;
          if (key) heights.set(key, height);
        }
        stick();
        if (scroller) lastScrollHeight.current = scroller.scrollHeight;
      });
      const observer = observerRef.current;
      observer.observe(element);
      return () => observer.unobserve(element);
    },
    [heights, stick],
  );

  useEffect(() => () => observerRef.current?.disconnect(), []);

  const measure = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      return observe(element);
    },
    [observe],
  );

  useLayoutEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    return observe(dock);
  }, [observe]);

  // Open at the bottom; turns that load above keep the one in view in place; new ones below keep the bottom.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || items === null) return;
    const head = keys[0] ?? null;
    if (firstKey.current === null) {
      scroller.scrollTop = scroller.scrollHeight;
      rewindow();
    } else if (head !== firstKey.current && !atBottom.current) {
      scroller.scrollTop += scroller.scrollHeight - lastScrollHeight.current;
    } else {
      stick();
    }
    firstKey.current = head;
    lastScrollHeight.current = scroller.scrollHeight;
  }, [items, keys, stick, rewindow]);

  const onScroll = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const bottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < BOTTOM_SLACK_PX;
    if (bottom !== atBottom.current) {
      atBottom.current = bottom;
      setAway(!bottom);
    }
    lastScrollHeight.current = scroller.scrollHeight;
    const current = latest.current;
    if (
      scroller.scrollTop < OLDER_AHEAD_PX &&
      current.hasOlder &&
      !current.loadingOlder &&
      !current.olderFailed &&
      current.items
    )
      current.onLoadOlder();
    rewindow();
  }, [rewindow]);

  const toNew = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    atBottom.current = true;
    setAway(false);
    setRange(null);
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' });
  };

  const toggle = useCallback((turnId: string) => {
    setToggled((current) => {
      const next = new Set(current);
      if (next.has(turnId)) next.delete(turnId);
      else next.add(turnId);
      return next;
    });
  }, []);

  // Stable handlers for memoized rows: they call the latest props.
  const handlers = useMemo<ITurnHandlers>(
    () => ({
      onToggle: toggle,
      onLoadSteps: (turnId) => latest.current.onLoadSteps?.(turnId) ?? Promise.resolve(false),
      onOpenFile: (path) => latest.current.onOpenFile?.(path),
      onContinueTurn: (turnId) => latest.current.onContinueTurn(turnId),
      onRetryTurn: (turnId) => latest.current.onRetryTurn(turnId),
      onRetryMessage: (clientId) => latest.current.onRetryMessage(clientId),
      onDeleteMessage: (clientId) => latest.current.onDeleteMessage(clientId),
      onResendMessage: (clientId) => latest.current.onResendMessage?.(clientId) ?? Promise.resolve(),
      renderGate: (permissionId) => latest.current.renderGate?.(permissionId) ?? null,
    }),
    [toggle],
  );

  const refContext = useMemo<IRefContext>(
    () => ({
      refs: props.refs ?? {},
      onOpen: (kind, label, href) => latest.current.onOpenRef?.(kind, label, href),
    }),
    [props.refs],
  );

  const drawn = items === null ? [] : items.slice(win.start, win.end);

  return (
    <div className="hx-chat">
      <div ref={scrollerRef} className="hx-feed" onScroll={onScroll} data-virtual={virtual || undefined}>
        <div className="hx-feed__inner">
          {items === null && !failed && <FeedSkeleton />}
          {items === null && failed && onRetryLoad && (
            <LoadFailed
              size={LOAD_FAILED_SIZE.page}
              title={t('next.load.feed')}
              reason={failedReason ?? t('next.feed.failed')}
              onRetry={onRetryLoad}
            />
          )}
          {items !== null && (
            <RefContext value={refContext}>
              <div className="hx-thread" data-density={density}>
                {hasOlder && (
                  <div className="hx-feed__older" role="status" aria-label={t('next.feed.older')}>
                    {loadingOlder && <Skeleton />}
                    {props.olderFailed && !loadingOlder && (
                      <LoadFailed
                        size={LOAD_FAILED_SIZE.inline}
                        title={t('next.load.older')}
                        reason={props.olderFailed}
                        onRetry={props.onLoadOlder}
                      />
                    )}
                  </div>
                )}
                {win.top > 0 && <Spacer px={win.top} />}
                {drawn.map((item) => (
                  <Row
                    key={rowKey(item)}
                    item={item}
                    open={item.kind === 'turn' && (density === 'full') !== toggled.has(item.key)}
                    enter={isNew(item, enterAfter)}
                    offline={offline}
                    machineName={machineName}
                    handlers={handlers}
                    modelLabel={modelLabel}
                    measure={measure}
                  />
                ))}
                {win.bottom > 0 && <Spacer px={win.bottom} />}
                {!items.some((x) => x.kind === 'turn' && x.turn.status === 'live') && waiting && (
                  <div className="hx-msg" data-kind="turn">
                    <WaitingLine agents={waiting.agents} onOpen={waiting.onOpen} />
                  </div>
                )}
                {!items.some((x) => x.kind === 'turn' && x.turn.status === 'live') &&
                  !waiting &&
                  workingSince !== null && (
                    <div className="hx-msg" data-kind="turn">
                      <NowBlock now={null} startedAt={workingSince} wait={null} machineName={machineName} />
                    </div>
                  )}
              </div>
            </RefContext>
          )}
        </div>
      </div>
      <div ref={dockRef} className="hx-dock">
        <button
          type="button"
          className="hx-tonew"
          data-shown={away || undefined}
          tabIndex={away ? 0 : -1}
          aria-hidden={!away}
          onClick={toNew}
        >
          <Icon name="chevron-down" size="sm" />
          {t('next.feed.toNew')}
        </button>
        <div className="hx-enter" data-enter="up" data-eb="520" data-ed="700">
          {props.dock}
        </div>
      </div>
    </div>
  );
};

export default Feed;
