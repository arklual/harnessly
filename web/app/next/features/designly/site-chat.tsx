// Where the design's chat lives beside the site (the design's .hx-site modes): «Остров» — the field over the site,
// folded into a pill when it is empty and left; «Окно» — the chat in a window over the site that moves by its head and
// grows by its corner; «Чат» — the chat docked to the left or the right edge, its border pulled for the width;
// «Правки» — only notes on the page's blocks. The field is one element in all of them: it moves, it does not remount,
// so the words and the focus stay. Over the field, the agent's live step with «Стоп». The field, the pill and the chat
// are dragged by their grabs (site-drag.ts): where they would stand shows in the ghost.
import Logo from '@/next/ui/logo';
import LoadFailed, { LOAD_FAILED_SIZE } from '@/next/ui/load-failed';
import Swap from '@/next/ui/swap';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  dragChatHead,
  dragFloatCorner,
  dragIsland,
  dragPill,
  dragSplit,
  type IFloat,
  type TDock,
  type TDropZone,
} from '@/next/features/designly/site-drag';
import Icon from '@/next/ui/icon';
import { RoundButton } from '@/next/ui/button';
import { plural, t } from '@/next/i18n';
import '@/next/styles/island.css';

export const SITE_MODES = ['island', 'float', 'chat', 'notes'] as const;
export type TSiteMode = (typeof SITE_MODES)[number];

const MODE_ICON = {
  island: 'panel-bottom',
  float: 'picture-in-picture-2',
  chat: 'panel-left',
  notes: 'message-square-text',
} as const;

export type { IFloat };

/** The first window: on the right at the top, nearly as tall as the page. */
export const firstFloat = (section: { width: number; height: number }): IFloat => {
  const w = 360;
  return {
    x: Math.max(12, section.width - w - 40),
    y: 64,
    w,
    h: Math.max(320, Math.min(560, section.height - 140)),
  };
};

export const SiteModes = ({ mode, onMode }: { mode: TSiteMode; onMode: (mode: TSiteMode) => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.style.setProperty('--seg-i', String(SITE_MODES.indexOf(mode)));
  }, [mode]);
  return (
    <div ref={ref} className="hx-site-modes" role="radiogroup" aria-label={t('next.site.modes')}>
      <span className="hx-site-modes__glider" />
      {SITE_MODES.map((id) => (
        <button
          key={id}
          type="button"
          className="hx-site-modes__item hx-tipped"
          role="radio"
          aria-checked={id === mode}
          aria-label={t(`next.site.mode.${id}`)}
          onClick={() => onMode(id)}
        >
          <Icon name={MODE_ICON[id]} size="sm" />
          <span className="hx-tip" data-pos="below" data-align="end">
            {t(`next.site.modeTip.${id}`)}
          </span>
        </button>
      ))}
    </div>
  );
};

export interface ISiteLogRow {
  key: string;
  who: 'user' | 'agent';
  body: ReactNode;
  /** How long it is: a row that grows scrolls the log down. */
  size: number;
}

/** A message of the person in the log: the words, then the blocks it was about as chips. */
export const SentWords = ({
  text,
  notes,
}: {
  text: string;
  notes: readonly { n: number; label: string }[];
}) => (
  <>
    {text}
    {notes.length > 0 && (
      <div className="hx-site-msg__targets">
        {notes.map((note) => (
          <span key={note.n} className="hx-site-chip" data-static="true">
            <Icon name="square-dashed-mouse-pointer" size="sm" />
            {note.label}
          </span>
        ))}
      </div>
    )}
  </>
);

export interface ISiteChatProps {
  title: string;
  /** null: the conversation's turns are still loading. */
  log: readonly ISiteLogRow[] | null;
  /** The turns did not come: why, and how to ask again. Only with log === null. */
  failed?: { reason: string; onRetry: () => void | Promise<unknown> } | null;
  mode: TSiteMode;
  float: IFloat | null;
  onFloat: (float: IFloat) => void;
  dock: TDock;
  /** The width of the docked chat. */
  width: number;
  onWidth: (width: number) => void;
  /** The chat was dragged to a place: an edge, a window, the field. */
  onZone: TDropZone;
  onHide: () => void;
  onOpenDrawer: () => void;
  /** The whole conversation on its own page: the steps, the questions, the files. */
  onOpenChat: (() => void) | null;
  /** On a phone: the site over the chat. */
  onOpenSite: () => void;
}

export const SiteChat = ({
  title,
  log,
  failed = null,
  mode,
  float,
  onFloat,
  dock,
  width,
  onWidth,
  onZone,
  onHide,
  onOpenDrawer,
  onOpenChat,
  onOpenSite,
}: ISiteChatProps) => {
  const logRef = useRef<HTMLDivElement>(null);
  // The rows the log came with are history: they do not enter again, only the ones that arrive after them do.
  const [settled, setSettled] = useState<ReadonlySet<string> | null>(null);
  if (log !== null && settled === null) setSettled(new Set(log.map((row) => row.key)));
  const shown = mode === 'chat' || mode === 'float';
  const last = log?.[log.length - 1];

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log?.length, last?.size, shown]);

  const moveBy = (event: ReactPointerEvent<HTMLElement>) => {
    if (mode === 'island' || mode === 'notes') return;
    dragChatHead(event, { mode, dock, float, onFloat, onZone });
  };
  const growBy = (event: ReactPointerEvent<HTMLElement>) => {
    if (float) dragFloatCorner(event, float, onFloat);
  };

  return (
    <>
      <aside className="hx-site__chat" aria-hidden={!shown}>
        <div className="hx-site__chat-head" onPointerDown={moveBy}>
          <button
            type="button"
            className="hx-head-btn hx-site__menu"
            aria-label={t('next.header.openMenu')}
            onClick={onOpenDrawer}
          >
            <Icon name="menu" />
          </button>
          <span className="hx-site__chat-title">{title}</span>
          <span className="hx-spacer" />
          <button
            type="button"
            className="hx-head-btn hx-site__open"
            aria-label={t('next.site.openSite')}
            onClick={onOpenSite}
          >
            <Icon name="app-window" />
          </button>
          {onOpenChat && (
            <button
              type="button"
              className="hx-head-btn hx-tipped"
              aria-label={t('next.site.openChat')}
              onClick={onOpenChat}
            >
              <Icon name="message-square" />
              <span className="hx-tip" data-pos="below" data-align="end">
                {t('next.site.openChat')}
              </span>
            </button>
          )}
          <button
            type="button"
            className="hx-head-btn hx-tipped hx-site__chat-x"
            aria-label={t('next.site.hideChat')}
            onClick={onHide}
          >
            <Icon name="x" />
            <span className="hx-tip" data-pos="below" data-align="end">
              {t('next.site.hideChatTip')}
            </span>
          </button>
        </div>
        <div className="hx-site__log" ref={logRef}>
          {log === null && failed !== null && (
            <LoadFailed
              size={LOAD_FAILED_SIZE.inline}
              title={t('next.load.log')}
              reason={failed.reason}
              onRetry={failed.onRetry}
            />
          )}
          {(log !== null || failed === null) && (
            <Swap
              ready={log !== null}
              contentClassName="hx-site__log-in"
              skeleton={
                <>
                  <span className="hx-sk hx-plan__sk" />
                  <span className="hx-sk hx-plan__sk" />
                </>
              }
            >
              {log?.length === 0 && <div className="hx-site__log-empty">{t('next.site.logEmpty')}</div>}
              {log?.map((row) => (
                <div
                  key={row.key}
                  className="hx-site-msg"
                  data-who={row.who}
                  data-settled={settled?.has(row.key) || undefined}
                >
                  <div className="hx-site-msg__text">{row.body}</div>
                </div>
              ))}
            </Swap>
          )}
        </div>
        <span className="hx-site__fres" aria-hidden="true" onPointerDown={growBy} />
      </aside>
      <div
        className="hx-site__split"
        aria-hidden="true"
        onPointerDown={(event) => dragSplit(event, { w: width, dock, onWidth, onClose: onHide })}
      >
        <span />
      </div>
      <div className="hx-site__ghost" aria-hidden="true">
        <span className="hx-site__ghost-label" />
      </div>
    </>
  );
};

/** The agent's state over the field. */
export type TIslandStatus =
  | { k: 'run'; text: string }
  /** It asks something the island cannot answer: the person goes to the chat. */
  | { k: 'wait'; text: string }
  | { k: 'done'; text: string }
  | null;

export interface ISiteIslandProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  /** There are words or notes, and no turn is running. */
  canSend: boolean;
  placeholder: string;
  /** The field is not taken yet: the conversation is being made. */
  sending: boolean;
  status: TIslandStatus;
  onStop: () => void;
  onDismiss: () => void;
  onOpenChat: (() => void) | null;
  /** Folded into the pill. */
  min: boolean;
  onMin: (min: boolean) => void;
  mode: TSiteMode;
  /** The field was dragged to a place, or pulled down to fold. */
  onZone: TDropZone;
  recording: boolean;
  onMic?: () => void;
  /** The notes going with the words, over the field. */
  extra?: ReactNode;
  /** How many notes go with the words: the folded pill says so. */
  notes: number;
  /** A click on the page picks a block for a note; null: the page cannot be picked from (no bridge yet). */
  pick: boolean | null;
  onPick: () => void;
}

const FIELD_MAX = 132;
const BLUR_MS = 140;

export const SiteIsland = (props: ISiteIslandProps) => {
  const { value, onChange, onSend, status, min, onMin, mode } = props;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.removeProperty('height');
    if (value) el.style.setProperty('height', `${Math.min(FIELD_MAX, el.scrollHeight)}px`);
  }, [value]);

  // «/» outside a field brings the folded field back.
  useEffect(() => {
    if (!min) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Element | null;
      if (event.key !== '/' || target?.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      onMin(false);
      inputRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [min, onMin]);

  const expand = () => {
    onMin(false);
    inputRef.current?.focus({ preventScroll: true });
  };

  // A press is the gesture's; a click that no pointer made is the keyboard's.
  const onPillClick = (event: ReactMouseEvent) => {
    if (event.detail === 0) expand();
  };

  const onBlur = () => {
    if (mode !== 'island') return;
    window.setTimeout(() => {
      const active = document.activeElement;
      if (inputRef.current?.value.trim() || props.recording || rootRef.current?.contains(active)) return;
      onMin(true);
    }, BLUR_MS);
  };

  return (
    <div className="hx-island" ref={rootRef}>
      <div className="hx-island__status" data-shown={status !== null} data-done={status?.k === 'done'}>
        <span className="hx-island__ic">
          <Icon name="loader-circle" size="sm" className="hx-island__spin" />
          <Icon name="circle-check" size="sm" className="hx-island__ok" />
        </span>
        <span className="hx-island__step">{status?.text}</span>
        <span className="hx-spacer" />
        {status?.k === 'run' && (
          <button type="button" className="hx-island__act" onClick={props.onStop}>
            {t('next.site.stop')}
          </button>
        )}
        {status?.k === 'wait' && props.onOpenChat && (
          <button type="button" className="hx-island__act" onClick={props.onOpenChat}>
            {t('next.site.answerInChat')}
          </button>
        )}
        {status?.k === 'done' && (
          <button
            type="button"
            className="hx-island__x"
            aria-label={t('next.site.dismiss')}
            onClick={props.onDismiss}
          >
            <Icon name="x" size="sm" />
          </button>
        )}
      </div>
      <div className="hx-island__box">
        <span
          className="hx-island__grab"
          title={t('next.site.grabTip')}
          onPointerDown={(event) => dragIsland(event, props.onZone)}
        />
        {props.extra}
        <div className="hx-island__row">
          <textarea
            ref={inputRef}
            className="hx-island__input"
            rows={1}
            placeholder={props.placeholder}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                onSend();
              }
              if (event.key === 'Escape' && mode === 'island' && !value.trim()) {
                event.preventDefault();
                inputRef.current?.blur();
                onMin(true);
              }
            }}
          />
          {props.pick !== null && (
            <button
              type="button"
              className="hx-head-btn hx-tipped"
              aria-pressed={props.pick}
              aria-label={t('next.notes.pick')}
              onClick={props.onPick}
            >
              <Icon name="square-dashed-mouse-pointer" />
              <span className="hx-tip" data-align="end">
                {t('next.notes.pickTip')}
                <kbd>V</kbd>
              </span>
            </button>
          )}
          {props.onMic && (
            <button
              type="button"
              className="hx-head-btn hx-tipped hx-island__mic"
              data-rec={props.recording}
              aria-label={t('next.composer.voice')}
              onClick={props.onMic}
            >
              <Icon name="mic" />
              <span className="hx-tip" data-align="end">
                {t('next.composer.voice')}
              </span>
            </button>
          )}
          <RoundButton
            icon="arrow-up"
            label={t('next.site.send')}
            variant="accent"
            size="sm"
            busy={props.sending}
            disabled={!props.canSend}
            onClick={onSend}
          />
        </div>
      </div>
      <button
        type="button"
        className="hx-island__mini"
        tabIndex={min ? 0 : -1}
        onPointerDown={(event) => dragPill(event, expand)}
        onClick={onPillClick}
      >
        <Logo className="hx-island__orb" />
        {props.notes > 0 ? plural(props.notes, 'next.site.askWith') : t('next.site.ask')}
        <kbd>/</kbd>
      </button>
    </div>
  );
};
