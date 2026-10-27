// The slides down the left of the editor (the board's .pr-strip): a numbered picture of each board, the one on screen
// ringed, and «＋ слайд», which asks the agent for a slide after the current one. In the chat's sidebar the same strip
// runs along the bottom without numbers (deck.css).
import { useEffect, useRef } from 'react';
import { t } from '@/next/i18n';
import type { IDeckBoard } from '@/next/features/designly/deck/deck-view';

export interface IDeckStripProps {
  boards: readonly IDeckBoard[];
  index: number;
  onGo: (index: number) => void;
  /** The picture of a board; null while it cannot be had (the deck not read yet). */
  thumb: (path: string) => string | null;
  /** Absent where the agent cannot be asked. */
  onAdd?: () => void;
}

const DeckStrip = ({ boards, index, onGo, thumb, onAdd }: IDeckStripProps) => {
  const ref = useRef<HTMLElement>(null);
  // The slide on screen stays in view as the arrows turn the slides.
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>('[data-on="1"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index]);
  return (
    <nav ref={ref} className="hx-deck__strip" aria-label={t('next.deck.strip.label')}>
      {boards.map((board, i) => {
        const src = thumb(board.path);
        return (
          <button
            key={board.path}
            type="button"
            className="hx-deck-th"
            data-on={i === index ? '1' : '0'}
            aria-current={i === index ? 'true' : undefined}
            aria-label={t('next.deck.strip.slide', { n: i + 1 })}
            title={board.title}
            onClick={() => onGo(i)}
          >
            <span>{i + 1}</span>
            <div className="hx-deck-mini">
              {src && <img src={src} alt="" loading="lazy" draggable={false} />}
            </div>
          </button>
        );
      })}
      {onAdd && (
        <button type="button" className="hx-deck-th__add" onClick={onAdd}>
          {t('next.deck.strip.add')}
        </button>
      )}
    </nav>
  );
};

export default DeckStrip;
