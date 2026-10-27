// The deck's bottom sheets of the phone. The notes sheet is here (the edit sheet of a tapped text is the shell's): the
// line under the slide is a button that opens it. «Слайд N · ~S с», the text in a 16 px field (the dictation while it
// listens), «Надиктовать» / «Остановить» and «✦ Короче». It rises over the slide, which moves up (`--esh`).
import { useState } from 'react';
import { saveNotes } from '@/next/features/designly/deck/deck-notes';
import type { IDeckDictation } from '@/next/features/designly/deck/dictation';
import { DICT } from '@/next/features/designly/deck/dictation-state';
import type { IDeckSlide } from '@/next/features/designly/deck/types';
import { deckNotesSeconds } from '@/next/features/designly/deck/notes-len';
import { t } from '@/next/i18n';
import type { MachineId } from '@/next/protocol/v2';
import Icon from '@/next/ui/icon';
import { PRESENCE, usePresence } from '@/next/ui/presence';
import { toast } from '@/next/ui/toast';

const SHEET_OUT_MS = 240;

export interface INotesSheetProps {
  machine: MachineId;
  artifact: string;
  /** The slide on screen; null while the deck is read. */
  slide: IDeckSlide | null;
  /** 0-based. */
  slideIndex: number;
  open: boolean;
  onClose: () => void;
  dict: IDeckDictation;
  /** The site stage's `ask`: «Короче» sends it. */
  ask?: (text: string) => void;
}

const Body = ({
  machine,
  artifact,
  slide,
  slideIndex,
  closing,
  onClose,
  dict,
  ask,
}: Omit<INotesSheetProps, 'open' | 'slide'> & { slide: IDeckSlide; closing: boolean }) => {
  const [text, setText] = useState(slide.notes);
  const [saving, setSaving] = useState(false);
  const target = { kind: 'slide', page: slide.id } as const;
  const listening = dict.state.phase === DICT.listening && dict.on(target);
  const tidying = dict.state.phase === DICT.tidying && dict.on(target);

  // The notes the dictation made replace the text in the field; what the person types stays theirs.
  const [seen, setSeen] = useState(slide.notes);
  if (slide.notes !== seen) {
    setSeen(slide.notes);
    setText(slide.notes);
  }

  const done = async () => {
    if (saving) return;
    setSaving(true);
    const ok = await saveNotes(machine, artifact, slide, text.trim());
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <section
      className="hx-deck-nsheet"
      data-closing={closing ? '1' : '0'}
      role="dialog"
      aria-label={t('next.deck.sheets.notesLabel', { n: slideIndex + 1 })}
    >
      <div className="hx-deck-grab" />
      <div className="hx-deck-nsheet__h">
        <b>{t('next.deck.sheets.notes')}</b>
        <span>{t('next.deck.sheets.notesMeta', { n: slideIndex + 1, s: deckNotesSeconds(text) })}</span>
        <button
          className="hx-btn"
          data-variant="primary"
          data-size="sm"
          type="button"
          disabled={saving}
          onClick={() => void done()}
        >
          {t('next.deck.sheets.done')}
        </button>
      </div>
      {listening ? (
        <div className="hx-deck-nsheet__text" data-live="1">
          {dict.said === '' ? t('next.deck.subs.listening') : dict.said}
        </div>
      ) : (
        <textarea
          className="hx-deck-nsheet__text"
          value={text}
          disabled={tidying}
          aria-label={t('next.deck.sheets.notesText')}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      <div className="hx-deck-nsheet__row">
        {dict.available && (
          <button
            className="hx-deck-nsheet__mic"
            type="button"
            data-on={listening ? '1' : '0'}
            disabled={tidying}
            onClick={() => dict.toggle(target, t('next.deck.subs.doneToast'))}
          >
            <Icon name={listening ? 'square' : 'mic'} size="sm" />
            {listening ? t('next.deck.sheets.stop') : t('next.deck.sheets.dictate')}
          </button>
        )}
        <button
          className="hx-deck-nsheet__ai"
          type="button"
          onClick={() => {
            toast(t('next.deck.toolbar.shorterToast'));
            ask?.(t('next.deck.sheets.shorterNotesAsk', { n: slideIndex + 1 }));
          }}
        >
          <Icon name="sparkles" size="sm" />
          {t('next.deck.sheets.shorter')}
        </button>
      </div>
    </section>
  );
};

/** The phone's notes sheet. Mount inside the shell root; it leaves with its own animation. */
export const NotesSheet = ({ open, slide, ...rest }: INotesSheetProps) => {
  const shown = usePresence(open && slide ? slide : null, SHEET_OUT_MS);
  if (!shown.value) return null;
  return (
    <Body key={shown.value.id} {...rest} slide={shown.value} closing={shown.state === PRESENCE.closing} />
  );
};
