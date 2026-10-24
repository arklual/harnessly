// A reference in the agent's text: an icon and a label, a card on hover after 280 ms (the design's .hx-ref), a click
// opens it. What the page knows about it comes from the feed's refs; otherwise only the label shows.
//
// A merge request is a chip only once the runtime has said where it opens (`!80` that no project of the chat has is
// plain text, never a chip that answers «nothing to open»). Where it fits several projects the click asks which, in a
// small list that leaves with an animation.
import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { bareRef } from '@/next/features/chat/refs';
import type { RefInfo, RefKind } from '@/next/features/chat/types';
import type { OpenChoice, OpenTarget } from '@/next/protocol/v2';
import { useOpenedRef, type IRefScope } from '@/next/stores/open-refs';
import Icon, { type TIconName } from '@/next/ui/icon';
import { usePresence } from '@/next/ui/presence';
import { t } from '@/next/i18n';

export interface IRefContext {
  refs: Readonly<Record<string, RefInfo>>;
  onOpen: ((kind: RefKind, label: string, href: string | null) => void) | null;
  /** The chat the chips belong to, whose runtime says where a merge request opens; null: nothing is asked. */
  scope: IRefScope | null;
  /** A place the runtime named, in the right pane. */
  onOpenTarget: ((target: OpenTarget) => void) | null;
}

export const RefContext = createContext<IRefContext>({
  refs: {},
  onOpen: null,
  scope: null,
  onOpenTarget: null,
});

const ICONS: Record<RefKind, TIconName> = {
  task: 'list-checks',
  mr: 'git-pull-request',
  file: 'file-code',
  link: 'link',
};

const KIND_KEYS: Record<RefKind, string> = {
  task: 'next.ref.task',
  mr: 'next.ref.mr',
  file: 'next.ref.file',
  link: 'next.ref.link',
};

/** The list's exit, as long as hx-refpick-out in chat.css. */
export const PICK_EXIT_MS = 160;
/** What the list takes: a row, the rows shown before it scrolls (max-height in chat.css) and its own padding. */
const PICK_ROW_PX = 52;
const PICK_ROWS = 5;
const PICK_PAD_PX = 8;

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

interface IPicking {
  choices: readonly OpenChoice[];
  below: boolean;
}

/** The list stands over the chip when the feed has room for it there, else under it where there is more room: the
 *  feed's top is the edge above, the dock over the field the edge below. */
const listGoesBelow = (chip: HTMLElement | null, rows: number): boolean => {
  if (!chip) return false;
  const need = Math.min(rows, PICK_ROWS) * PICK_ROW_PX + PICK_PAD_PX;
  const at = chip.getBoundingClientRect();
  const feed = chip.closest('.hx-feed')?.getBoundingClientRect();
  const dock = document.querySelector('.hx-dock')?.getBoundingClientRect();
  const above = at.top - (feed?.top ?? 0);
  const below = Math.min(feed?.bottom ?? window.innerHeight, dock?.top ?? window.innerHeight) - at.bottom;
  return above < need && below > above;
};

interface IRefChipProps {
  kind: RefKind;
  label: string;
  href?: string | null;
  /** What the chip says when it is not the label itself (a link's text). */
  text?: string;
  /** The project the text names before a merge request («harnessly» in «harnessly !80»). */
  hint?: string | null;
}

const RefChip = ({ kind, label, href = null, text, hint = null }: IRefChipProps) => {
  const { refs, onOpen, scope, onOpenTarget } = useContext(RefContext);
  const info = refs[label] ?? bareRef(kind, label);
  const asks = kind === 'mr' && scope !== null && onOpenTarget !== null;
  const ref = hint ? `${hint} ${label}` : label;
  const answer = useOpenedRef(asks ? scope : null, asks ? ref : null);
  const [picking, setPicking] = useState<IPicking | null>(null);
  const { value: shown, state } = usePresence(picking, PICK_EXIT_MS);
  const host = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!picking) return;
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setPicking(null);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [picking]);

  // A merge request nobody has said a place for is a word of the text.
  if (asks && !answer?.open) return text ?? label;

  const place = answer?.open ?? null;
  const open = () => {
    if (!place || !onOpenTarget) {
      onOpen?.(kind, label, href);
      return;
    }
    if (!place.choices) {
      onOpenTarget(place);
      return;
    }
    setPicking(
      picking ? null : { choices: place.choices, below: listGoesBelow(chip.current, place.choices.length) },
    );
  };
  const choose = (choice: OpenChoice) => {
    setPicking(null);
    onOpenTarget?.({ tab: choice.tab, target: choice.target });
  };
  const onListKey = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setPicking(null);
      chip.current?.focus();
      return;
    }
    const step = STEPS[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + step + items.length) % items.length]?.focus();
  };

  const body = (
    <span
      ref={chip}
      className="hx-ref"
      data-type={kind}
      role="button"
      tabIndex={0}
      aria-haspopup={place?.choices ? 'menu' : undefined}
      aria-expanded={place?.choices ? picking !== null : undefined}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      }}
    >
      <Icon name={ICONS[kind]} size="sm" />
      {text ?? info.label}
      {info.title && !picking && (
        <span className="hx-ref__card" role="tooltip">
          <span className="hx-ref__kind">
            <Icon name={ICONS[kind]} size="sm" />
            {t(KIND_KEYS[kind])}
          </span>
          <span className="hx-ref__title">{info.title}</span>
          {(info.status || info.meta) && (
            <span className="hx-ref__row">
              {info.status && (
                <span className="hx-ref__status" data-tone={info.tone ?? undefined}>
                  {info.status}
                </span>
              )}
              {info.meta && <span className="hx-ref__meta">{info.meta}</span>}
            </span>
          )}
          <span className="hx-ref__go">{t('next.ref.open')}</span>
        </span>
      )}
    </span>
  );
  if (!place?.choices) return body;
  return (
    <span ref={host} className="hx-refhost">
      {body}
      {shown && (
        <span
          ref={list}
          className="hx-refpick"
          role="menu"
          aria-label={t('next.ref.pick')}
          data-state={state}
          data-side={shown.below ? 'below' : 'above'}
          onKeyDown={onListKey}
        >
          {shown.choices.map((choice) => (
            <button
              key={choice.target}
              type="button"
              role="menuitem"
              className="hx-refpick__item"
              onClick={() => choose(choice)}
            >
              <span className="hx-refpick__project">{choice.label}</span>
              {choice.detail && <span className="hx-refpick__title">{choice.detail}</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
};

export default RefChip;
