// Where the design's chat lives beside the site (the design's .hx-site modes): «Остров» — the field over the site,
// folded into a pill when it is empty and left; «Окно» — the chat in a window over the site that moves by its head and
// grows by its corner; «Чат» — the chat on the left; «Правки» — only notes on the page's blocks. The field is one element in all of them: it moves, it does not
// remount, so the words and the focus stay. Over the field, the agent's live step with «Стоп».
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import Icon from '@/next/ui/icon';
import { RoundButton } from '@/next/ui/button';
import { t } from '@/next/i18n';
import '@/next/styles/island.css';

export const SITE_MODES = ['island', 'float', 'chat', 'notes'] as const;
export type TSiteMode = (typeof SITE_MODES)[number];

const MODE_ICON = {
  island: 'panel-bottom',
  float: 'picture-in-picture-2',
  chat: 'panel-left',
  notes: 'message-square-text',
} as const;

/** The window of «Окно» in the section's pixels. */
export interface IFloat {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FLOAT_MIN = { w: 300, h: 280 } as const;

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
  mode: TSiteMode;
  float: IFloat | null;
  onFloat: (float: IFloat, done: boolean) => void;
  onHide: () => void;
  onOpenDrawer: () => void;
  /** The whole conversation on its own page: the steps, the questions, the files. */
  onOpenChat: (() => void) | null;
  /** On a phone: the site over the chat. */
  onOpenSite: () => void;
}

/** Drags with the pointer from its press: the start and the move's offset go to `move`. */
const drag = (event: ReactPointerEvent, move: (dx: number, dy: number, done: boolean) => void) => {
  const x0 = event.clientX;
  const y0 = event.clientY;
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture(event.pointerId);
  const onMove = (e: PointerEvent) => move(e.clientX - x0, e.clientY - y0, false);
  const onUp = (e: PointerEvent) => {
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onUp);
    move(e.clientX - x0, e.clientY - y0, true);
  };
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onUp);
};

export const SiteChat = ({
  title,
  log,
  mode,
  float,
  onFloat,
  onHide,
  onOpenDrawer,
  onOpenChat,
  onOpenSite,
}: ISiteChatProps) => {
  const logRef = useRef<HTMLDivElement>(null);
  const shown = mode === 'chat' || mode === 'float';
  const last = log?.[log.length - 1];

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log?.length, last?.size, shown]);

  const moveBy = (event: ReactPointerEvent) => {
    if (mode !== 'float' || !float || (event.target as Element).closest('button')) return;
    drag(event, (dx, dy, done) => onFloat({ ...float, x: float.x + dx, y: Math.max(0, float.y + dy) }, done));
  };
  const growBy = (event: ReactPointerEvent) => {
    if (!float) return;
    drag(event, (dx, dy, done) =>
      onFloat(
        { ...float, w: Math.max(FLOAT_MIN.w, float.w + dx), h: Math.max(FLOAT_MIN.h, float.h + dy) },
        done,
      ),
    );
  };

  return (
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
        {log === null && (
          <>
            <span className="hx-sk hx-plan__sk" />
            <span className="hx-sk hx-plan__sk" />
          </>
        )}
        {log?.length === 0 && <div className="hx-site__log-empty">{t('next.site.logEmpty')}</div>}
        {log?.map((row) => (
          <div key={row.key} className="hx-site-msg" data-who={row.who}>
            <div className="hx-site-msg__text">{row.body}</div>
          </div>
        ))}
      </div>
      <span className="hx-site__fres" aria-hidden="true" onPointerDown={growBy} />
    </aside>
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
  recording: boolean;
  onMic?: () => void;
  /** The notes going with the words, over the field. */
  extra?: ReactNode;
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
        onClick={() => {
          onMin(false);
          inputRef.current?.focus({ preventScroll: true });
        }}
      >
        <span className="hx-island__orb" />
        {t('next.site.ask')}
        <kbd>/</kbd>
      </button>
    </div>
  );
};
