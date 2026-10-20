import { TextQuote, X } from 'lucide-react';
import type { ISideChatExcerptChip } from '@/lib/hl-side-chat-store';

interface ISideChatExcerptChipsProps {
  excerpts: readonly ISideChatExcerptChip[];
  onRemove?: (id: string) => void;
}

/** Fragments of the timeline that go along with the question: «Фрагмент» with the quote, removable until the question is sent. */
const SideChatExcerptChips = ({ excerpts, onRemove }: ISideChatExcerptChipsProps) => {
  if (!excerpts.length) return null;
  return (
    <ul className="tw-sidechat-chips" aria-label="Фрагменты к вопросу">
      {excerpts.map((excerpt) => (
        <li key={excerpt.id} className="tw-sidechat-chip">
          <p className="tw-sidechat-chip-quote" title={excerpt.quote}>
            {excerpt.quote}
          </p>
          <span className="tw-sidechat-chip-label">
            <TextQuote aria-hidden="true" />
            Фрагмент
          </span>
          {onRemove && (
            <button
              type="button"
              className="tw-sidechat-chip-remove"
              onClick={() => onRemove(excerpt.id)}
              aria-label="Убрать фрагмент из вопроса"
              title="Убрать фрагмент"
            >
              <X aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
};

export default SideChatExcerptChips;
