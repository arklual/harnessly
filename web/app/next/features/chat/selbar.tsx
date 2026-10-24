// Text picked in the agent's answers gets a bar over it (the design's .hx-selbar): «Comment» asks for a remark first,
// «Quote» takes it as is; either goes to the field as a chip. A finger has no mouseup, so on touch the bar waits until
// the handles stop moving. The bar leaves in 160 ms on a press elsewhere; a scroll of the feed carries it along.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import { usePresence } from '@/next/ui/presence';

export const SELBAR_EXIT_MS = 160;
const TOUCH_SETTLE_MS = 380;
const BELOW_UNDER_PX = 140;

interface IPicked {
  text: string;
  x: number;
  y: number;
  bottom: number;
  mode: 'bar' | 'note';
}

interface ISelBarProps {
  /** A quote, with the person's remark when they wrote one. */
  onAdd: (text: string, note: string | null) => void;
}

const coarse = () => window.matchMedia('(pointer: coarse)').matches;

const pickedNow = (): Omit<IPicked, 'mode'> | null => {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  const node = sel.getRangeAt(0).commonAncestorContainer;
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  if (
    text.length < 2 ||
    !el?.closest('.hx-thread') ||
    el.closest('.hx-msg-user, textarea, input, .hx-selbar')
  )
    return null;
  const r = sel.getRangeAt(0).getBoundingClientRect();
  return { text, x: Math.round(r.left + r.width / 2), y: Math.round(r.top), bottom: Math.round(r.bottom) };
};

const SelBar = ({ onAdd }: ISelBarProps) => {
  const [picked, setPicked] = useState<IPicked | null>(null);
  const { value, state } = usePresence(picked, SELBAR_EXIT_MS);
  const ref = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noting = picked?.mode === 'note';

  useEffect(() => {
    let settle = 0;
    const look = () => {
      const now = pickedNow();
      // A remark being written keeps its bar whatever the selection does meanwhile.
      setPicked((have) => {
        if (have?.mode === 'note') return have;
        return now ? { ...now, mode: 'bar' } : null;
      });
    };
    const up = (event: Event) => {
      if (event instanceof globalThis.KeyboardEvent && !event.shiftKey) return;
      if ((event.target as Element | null)?.closest?.('.hx-selbar')) return;
      window.setTimeout(look, 0);
    };
    const changed = () => {
      if (!coarse()) return;
      window.clearTimeout(settle);
      settle = window.setTimeout(look, TOUCH_SETTLE_MS);
    };
    const down = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.hx-selbar')) setPicked(null);
    };
    // The feed scrolls under the bar: the bar follows the picked text (a scroll the page makes itself must not close it).
    const scrolled = (event: Event) => {
      if ((event.target as Element).closest?.('.hx-feed')) look();
    };
    document.addEventListener('mouseup', up);
    document.addEventListener('keyup', up);
    document.addEventListener('selectionchange', changed);
    document.addEventListener('pointerdown', down);
    document.addEventListener('scroll', scrolled, true);
    return () => {
      window.clearTimeout(settle);
      document.removeEventListener('mouseup', up);
      document.removeEventListener('keyup', up);
      document.removeEventListener('selectionchange', changed);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('scroll', scrolled, true);
    };
  }, []);

  // Where the picked text is: geometry, written into the bar's custom properties.
  useEffect(() => {
    if (!value || !ref.current) return;
    const below = value.y < BELOW_UNDER_PX || coarse();
    ref.current.style.setProperty('--x', `${value.x}px`);
    ref.current.style.setProperty('--y', `${below ? value.bottom : value.y}px`);
    ref.current.dataset.below = String(below);
  }, [value]);

  useEffect(() => {
    if (noting) noteRef.current?.focus();
  }, [noting]);

  const add = useCallback(
    (note: string | null) => {
      if (!picked) return;
      onAdd(picked.text, note);
      window.getSelection()?.removeAllRanges();
      setPicked(null);
    },
    [picked, onAdd],
  );

  const save = () => {
    const note = noteRef.current?.value.trim() ?? '';
    if (note) add(note);
    else noteRef.current?.focus();
  };

  const onNoteKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') setPicked(null);
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      save();
    }
  };

  if (!value) return null;
  return (
    <div
      ref={ref}
      className="hx-selbar"
      data-anim={state}
      data-mode={value.mode}
      role="dialog"
      aria-label={t('next.selbar.label')}
    >
      {value.mode === 'bar' && (
        <>
          <button
            type="button"
            className="hx-selbar__btn"
            onClick={() => setPicked((now) => now && { ...now, mode: 'note' })}
          >
            <Icon name="message-square-text" size="sm" />
            {t('next.selbar.comment')}
          </button>
          <button type="button" className="hx-selbar__btn" onClick={() => add(null)}>
            <Icon name="text-quote" size="sm" />
            {t('next.selbar.quote')}
          </button>
        </>
      )}
      {value.mode === 'note' && (
        <>
          <div className="hx-selbar__q">
            «{value.text.length > 90 ? `${value.text.slice(0, 89).trim()}…` : value.text}»
          </div>
          <textarea
            ref={noteRef}
            className="hx-note__input"
            rows={2}
            placeholder={t('next.selbar.notePlaceholder')}
            onKeyDown={onNoteKey}
          />
          <div className="hx-selbar__foot">
            <span className="hx-spacer" />
            <button
              type="button"
              className="hx-btn"
              data-size="sm"
              data-variant="ghost"
              onClick={() => setPicked(null)}
            >
              {t('next.selbar.cancel')}
            </button>
            <button type="button" className="hx-btn" data-size="sm" data-variant="primary" onClick={save}>
              {t('next.selbar.add')}
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default SelBar;
