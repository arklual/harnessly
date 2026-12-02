// The assistant's talk (HRN-1867), drawn with the chat's own parts as the ChatGPT screen is (chat.css): the person's
// lines are the chat's bubbles, the assistant's lines run on as one answer in the chat's Markdown, no avatars; what it
// did (started a chat, sent to one, read one, looked in memory) sits in the answer as the chat's folded step line, its
// long part (`detail`) opened by a click, the chat it is about as a link. A pause of half an hour or more puts the time
// between the lines. The live partial line sits at the bottom.
import { lazy, Suspense, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { IAssistantLine, TAssistantEvent } from '@/next/features/assistant/api';
import type { ILiveLine } from '@/next/features/assistant/store';
import { locale, t } from '@/next/i18n';
import { clock, startOfDay } from '@/next/i18n/format';
import Icon from '@/next/ui/icon';

const Markdown = lazy(() => import('@/next/features/chat/markdown'));

const EVENT_ICON: Record<TAssistantEvent, string> = {
  created: 'plus',
  sent: 'send',
  focused: 'pin',
  stopped: 'circle-stop',
  done: 'circle-check',
  asked: 'circle-question-mark',
  failed: 'triangle-alert',
  note: 'eye',
};

/** A pause this long between two lines shows the time of the next one. */
const PAUSE_MS = 30 * 60_000;

type TBlock =
  | { k: 'when'; id: string; at: number }
  | { k: 'user'; id: string; line: IAssistantLine }
  | { k: 'turn'; id: string; lines: IAssistantLine[] };

/** The lines as the feed shows them: the person's one by one, the assistant's and its events run on as one answer. */
export const blocksOf = (lines: readonly IAssistantLine[]): TBlock[] => {
  const out: TBlock[] = [];
  let prev: IAssistantLine | null = null;
  for (const line of lines) {
    if (!prev || line.at - prev.at >= PAUSE_MS) out.push({ k: 'when', id: `when-${line.id}`, at: line.at });
    const last = out[out.length - 1];
    if (line.role === 'user') out.push({ k: 'user', id: line.id, line });
    else if (last?.k === 'turn') last.lines.push(line);
    else out.push({ k: 'turn', id: line.id, lines: [line] });
    prev = line;
  }
  return out;
};

const whenText = (at: number, now: number): string => {
  if (at >= startOfDay(now)) return clock(at);
  const date = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(at);
  return `${date}, ${clock(at)}`;
};

interface IEventProps {
  line: IAssistantLine;
  chatTitle?: string;
  onOpenChat: (conv: string) => void;
}

export const EventLine = ({ line, chatTitle, onOpenChat }: IEventProps) => {
  const [open, setOpen] = useState(false);
  const kind = line.kind ?? 'note';
  return (
    <div className="hx-asst-event" data-kind={kind} data-open={open || undefined}>
      <div className="hx-asst-event__row">
        <button
          type="button"
          className="hx-work__head hx-asst-event__main"
          aria-expanded={line.detail ? open : undefined}
          disabled={!line.detail}
          onClick={() => setOpen((v) => !v)}
        >
          <Icon name={EVENT_ICON[kind] ?? 'info'} size="sm" />
          <span className="hx-asst-event__text">{line.text}</span>
          {line.detail && <Icon name="chevron-right" size="sm" className="hx-asst-event__chev" />}
        </button>
        {line.chat && (
          <button
            type="button"
            className="hx-asst-event__chip"
            onClick={() => onOpenChat(line.chat as string)}
            aria-label={t('next.assistant.openChat')}
          >
            {chatTitle || t('next.assistant.chatChip')}
            <Icon name="arrow-up-right" size="sm" />
          </button>
        )}
      </div>
      {open && line.detail && <div className="hx-asst-event__detail">{line.detail}</div>}
    </div>
  );
};

const Said = ({ text }: { text: string }) => (
  <Suspense fallback={<div className="hx-md">{text}</div>}>
    <Markdown md={text} />
  </Suspense>
);

const Bubble = ({ text, live = false }: { text: string; live?: boolean }) => (
  <div className="hx-msg" data-kind="user">
    <div className="hx-msg-user hx-asst-user" data-send="sent" data-live={live || undefined}>
      <div className="hx-bubble">
        {text.split('\n').map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
    </div>
  </div>
);

interface IFeedProps {
  lines: readonly IAssistantLine[];
  live: ILiveLine | null;
  titles: Record<string, string>;
  complete: boolean;
  /** What an empty talk shows in its place (the greeting and what to ask). */
  hello?: ReactNode;
  onOpenChat: (conv: string) => void;
  onNeedOlder: () => void;
}

const NEAR_PX = 120;

const Feed = ({ lines, live, titles, complete, hello = null, onOpenChat, onNeedOlder }: IFeedProps) => {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const prevHeight = useRef(0);
  const prevFirst = useRef<string | undefined>(undefined);
  const first = lines[0]?.id;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (prevFirst.current !== undefined && first !== prevFirst.current && !stick.current) {
      // Older lines came in front: the view stays on the line it was on.
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
    prevFirst.current = first;
    prevHeight.current = el.scrollHeight;
  }, [lines, live, first]);

  const [now] = useState(() => Date.now());
  const blocks = blocksOf(lines);
  const lastTurn = blocks[blocks.length - 1]?.k === 'turn';

  const liveAnswer = live?.role === 'assistant' && (
    <p className="hx-asst-live">
      {live.text}
      <span className="hx-asst-live__dots" aria-hidden="true" />
    </p>
  );

  return (
    <div
      className="hx-feed hx-asst-feed"
      ref={box}
      role="log"
      aria-live="polite"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_PX;
        prevHeight.current = el.scrollHeight;
        if (el.scrollTop < 40 && !complete) onNeedOlder();
      }}
    >
      <div className="hx-feed__inner">
        <div className="hx-thread hx-asst-thread">
          {hello}
          {blocks.map((b, i) => {
            if (b.k === 'when')
              return (
                <div key={b.id} className="hx-asst-when">
                  {whenText(b.at, now)}
                </div>
              );
            if (b.k === 'user') return <Bubble key={b.id} text={b.line.text} />;
            const tail = i === blocks.length - 1;
            return (
              <div key={b.id} className="hx-msg hx-asst-turn" data-kind="turn">
                {b.lines.map((line) =>
                  line.role === 'event' ? (
                    <EventLine
                      key={line.id}
                      line={line}
                      chatTitle={line.chat ? titles[line.chat] : undefined}
                      onOpenChat={onOpenChat}
                    />
                  ) : (
                    <div key={line.id} className="hx-asst-said" data-role={line.role}>
                      <Said text={line.text} />
                    </div>
                  ),
                )}
                {tail && liveAnswer}
              </div>
            );
          })}
          {live?.role === 'assistant' && !lastTurn && (
            <div className="hx-msg hx-asst-turn" data-kind="turn">
              {liveAnswer}
            </div>
          )}
          {live?.role === 'user' && <Bubble text={live.text} live />}
        </div>
      </div>
    </div>
  );
};

export default Feed;
