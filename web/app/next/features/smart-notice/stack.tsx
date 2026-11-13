// The stack of what waits, in the chat's right column, as the notifications of a phone (iOS, One UI): folded it is the
// newest card with the edges of the others under it; a tap spreads it into the list, grouped by chat, with «Свернуть»
// and «Очистить всё». A card opens in place — what is asked, whole, and the answer right there when there is one —
// and never leaves its spot for the middle of the screen. A swipe aside or «Убрать» takes a card off the stack (the
// chat still waits; the notification centre keeps it). Everything moves on transform and opacity only: the cards
// slide and fade, the ones around a card that came or went spring to their new places (useFlip), and one that is
// answered elsewhere leaves with the same flight as a swipe.
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/next/i18n';
import { formatAgo } from '@/next/i18n/format';
import Icon from '@/next/ui/icon';
import { PRESENCE, usePresentFlag } from '@/next/ui/presence';
import { LEAVE_MS, useFlip, useSwipe } from '@/next/features/notifications/motion';
import type { IDrop } from '@/next/stores/smart-drops';
import { snap } from './fly';
import { Chip, SMART_KIND } from './smart-notice';

/** How long the list takes to fold back into the stack, ms (styles/notice-stack.css). */
export const FOLD_MS = 240;
/** A card's details close in this long (styles/notice-stack.css). */
const DETAIL_MS = 260;
/** Edges of the cards under the top one in a folded stack. */
const UNDER = 2;
const MINUTE_MS = 60_000;
/** The cards that come in one after another when the stack spreads; the rest come with the last of them. */
const STAGGER_STEPS = 5;

/** A card asked back into the smart notice: its key, where it stands and a copy of what it shows. */
export type TStackBack = (key: string, from: DOMRect | null, view: HTMLElement | null) => void;

export interface INoticeStackProps {
  drops: readonly IDrop[];
  now: number;
  /** The heading: «Ждут ответа», «Машина». */
  label: string;
  /** «Ответить» or «Подробнее» where the answer is not in the card: the smart notice takes it back, open. */
  onBack: TStackBack;
  onOpenChat?: (chatId: string) => void;
  onDismiss: (keys: readonly string[]) => void;
  /** The answer in place (a question's options, a permission's buttons); null where there is none. */
  renderAnswer?: (drop: IDrop, open: boolean, toggle: () => void) => ReactNode;
}

interface IShown {
  drop: IDrop;
  /** Answered elsewhere: it flies off, then goes. */
  gone: boolean;
}

/** The drops with the ones that just went kept for their flight off; the same list while nothing changed. */
const useLeaving = (drops: readonly IDrop[]): readonly IShown[] => {
  const [shown, setShown] = useState<readonly IShown[]>(() => drops.map((drop) => ({ drop, gone: false })));
  const [was, setWas] = useState(drops);
  if (was !== drops) {
    setWas(drops);
    const keys = new Set(drops.map((d) => d.item.key));
    const next: IShown[] = drops.map((drop) => ({ drop, gone: false }));
    // A card that went stays where it stood, so its flight starts from its place.
    shown.forEach((s, i) => {
      if (!keys.has(s.drop.item.key)) next.splice(Math.min(i, next.length), 0, { drop: s.drop, gone: true });
    });
    setShown(next);
  }
  const anyGone = shown.some((s) => s.gone);
  useEffect(() => {
    if (!anyGone) return;
    const timer = window.setTimeout(() => setShown((all) => all.filter((s) => !s.gone)), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [anyGone]);
  return shown;
};

interface ICardProps {
  drop: IDrop;
  /** The minute for «when», or the second for a code's ring: a card does not redraw every second for nothing. */
  now: number;
  open: boolean;
  gone: boolean;
  index: number;
  onToggle: (key: string) => void;
  onBack: TStackBack;
  onOpenChat?: (chatId: string) => void;
  onDismiss: (keys: readonly string[]) => void;
  renderAnswer?: INoticeStackProps['renderAnswer'];
}

const Card = memo(
  ({ drop, now, open, gone, index, onToggle, onBack, onOpenChat, onDismiss, renderAnswer }: ICardProps) => {
    const el = useRef<HTMLLIElement | null>(null);
    const [leaving, setLeaving] = useState(false);
    const more = usePresentFlag(open, DETAIL_MS);
    const { item, what } = drop;
    const key = item.key;
    const away = useCallback(() => onDismiss([key]), [onDismiss, key]);
    useSwipe(el, !leaving && !gone, away);
    useEffect(() => {
      if (!leaving) return;
      const timer = window.setTimeout(away, LEAVE_MS);
      return () => window.clearTimeout(timer);
    }, [leaving, away]);
    const toggle = () => onToggle(key);
    const back = () => onBack(key, el.current?.getBoundingClientRect() ?? null, snap(el.current));
    const answer = more.mounted && renderAnswer ? renderAnswer(drop, open, toggle) : null;
    const machine = item.kind === SMART_KIND.machine;
    return (
      <li
        ref={el}
        className="hx-ns__card"
        data-flip={key}
        data-drop-key={key}
        data-kind={item.kind}
        data-open={open || undefined}
        data-leaving={leaving || gone || undefined}
        data-i={Math.min(index, STAGGER_STEPS)}
      >
        <div className="hx-ns__line">
          <button type="button" className="hx-ns__hit" aria-expanded={open} onClick={toggle}>
            <Chip item={item} now={now} sent={false} />
            <span className="hx-ns__lines">
              <span className="hx-ns__t1">
                <b className="hx-ns__title">{item.title}</b>
                <span className="hx-ns__when">{formatAgo(item.at, now)}</span>
              </span>
              <span className="hx-ns__text">{item.text}</span>
            </span>
          </button>
          <button
            type="button"
            className="hx-ns__x"
            aria-label={t('next.smart.stack.remove')}
            title={t('next.smart.stack.remove')}
            onClick={() => setLeaving(true)}
          >
            <Icon name="x" size="sm" />
          </button>
        </div>
        <div
          className="hx-ns__fold"
          data-state={more.mounted && more.state === PRESENCE.closing ? 'closing' : undefined}
        >
          <div className="hx-ns__inner" data-no-swipe>
            {more.mounted && (
              <div className="hx-ns__more">
                {what !== null && what !== item.text && <p className="hx-ns__what">{what}</p>}
                {item.summary && <p className="hx-ns__what">{item.summary}</p>}
                {answer}
                <div className="hx-ns__acts">
                  {answer === null && (
                    <button type="button" className="hx-ns__btn" data-main onClick={back}>
                      {t(machine ? 'next.smart.stack.details' : 'next.smart.answer')}
                    </button>
                  )}
                  {item.chatId !== null && onOpenChat && (
                    <button
                      type="button"
                      className="hx-ns__btn"
                      onClick={() => onOpenChat(item.chatId as string)}
                    >
                      {t('next.smart.stack.openChat')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </li>
    );
  },
);
Card.displayName = 'StackCard';

/** The cards by chat, in the order their newest came: a chat's cards stand together under its name. */
const byChat = (shown: readonly IShown[]): IShown[][] => {
  const groups = new Map<string, IShown[]>();
  for (const s of shown) {
    const key = s.drop.item.chatId ?? s.drop.item.key;
    const group = groups.get(key);
    if (group) group.push(s);
    else groups.set(key, [s]);
  }
  return [...groups.values()];
};

const NoticeStack = ({
  drops,
  now,
  label,
  onBack,
  onOpenChat,
  onDismiss,
  renderAnswer,
}: INoticeStackProps) => {
  const shown = useLeaving(drops);
  const [expanded, setExpanded] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const list = useRef<HTMLUListElement | null>(null);
  const live = shown.filter((s) => !s.gone);
  const pile = live.length > 1;
  // One card has no stack to fold into; the list folds back with its own animation before the stack shows.
  const spread = usePresentFlag(expanded || !pile, FOLD_MS);
  const folding = spread.mounted && spread.state === PRESENCE.closing;
  useFlip(list, spread.mounted);
  // A stack of one left folds by itself, so the next one that comes starts folded.
  if (expanded && live.length <= 1) setExpanded(false);
  const minute = Math.floor(now / MINUTE_MS) * MINUTE_MS;
  const toggle = useCallback((key: string) => setOpenKey((was) => (was === key ? null : key)), []);
  if (shown.length === 0) return null;

  const top = live[0] ?? shown[0];
  const tick = (drop: IDrop) => (drop.item.until !== null ? now : minute);
  let index = 0;
  const cards = byChat(shown).map((group) => {
    const head = group[0].drop.item;
    const many = group.filter((s) => !s.gone).length > 1;
    return (
      <li key={`g:${head.chatId ?? head.key}`} className="hx-ns__group">
        {many && (
          <span className="hx-ns__gname" data-flip={`gn:${head.chatId ?? head.key}`}>
            {head.title}
            <span className="hx-ns__gcount">{group.length}</span>
          </span>
        )}
        <ul className="hx-ns__cards">
          {group.map((s) => (
            <Card
              key={s.drop.item.key}
              drop={s.drop}
              now={tick(s.drop)}
              open={openKey === s.drop.item.key && !s.gone}
              gone={s.gone}
              index={index++}
              onToggle={toggle}
              onBack={onBack}
              onOpenChat={onOpenChat}
              onDismiss={onDismiss}
              renderAnswer={renderAnswer}
            />
          ))}
        </ul>
      </li>
    );
  });

  return (
    <section className="hx-ns" data-state={spread.mounted ? 'spread' : 'folded'} aria-label={label}>
      <div className="hx-ns__head">
        <span className="hx-ns__label">{label}</span>
        {live.length > 1 && <span className="hx-ns__count">{live.length}</span>}
        <span className="hx-ns__tools">
          {expanded && pile && (
            <button type="button" className="hx-ns__link" onClick={() => setExpanded(false)}>
              {t('next.smart.stack.collapse')}
            </button>
          )}
          {(expanded || !pile) && (
            <button
              type="button"
              className="hx-ns__link"
              onClick={() => onDismiss(live.map((s) => s.drop.item.key))}
            >
              {t('next.smart.stack.clearAll')}
            </button>
          )}
        </span>
      </div>
      {spread.mounted ? (
        <ul ref={list} className="hx-ns__list" data-folding={folding || undefined}>
          {cards}
        </ul>
      ) : (
        <button
          type="button"
          className="hx-ns__pile"
          aria-label={t('next.smart.stack.expand', { n: live.length })}
          onClick={() => setExpanded(true)}
        >
          <span className="hx-ns__face" data-drop-key={top.drop.item.key}>
            <Chip item={top.drop.item} now={tick(top.drop)} sent={false} />
            <span className="hx-ns__lines">
              <span className="hx-ns__t1">
                <b className="hx-ns__title">{top.drop.item.title}</b>
                <span className="hx-ns__when">{formatAgo(top.drop.item.at, minute)}</span>
              </span>
              <span className="hx-ns__text">{top.drop.item.text}</span>
            </span>
          </span>
          {live.slice(1, UNDER + 1).map((s, i) => (
            <span key={s.drop.item.key} className="hx-ns__under" data-depth={i + 1} aria-hidden="true" />
          ))}
          <span className="hx-ns__rest">{t('next.smart.stack.more', { n: live.length - 1 })}</span>
        </button>
      )}
    </section>
  );
};

export default NoticeStack;
