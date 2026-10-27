// The phone's sheets over the editor. Each part keeps its own sheet here as a separate component: the edit sheet is the
// shell's (WP3), the notes sheet the panel's (WP4).
//
// EditSheet (the board's .pr-esheet): a tap on text of the slide opens it; the slide rises above it (`--esh`, the
// shell's data-es). It has the text's tools in a row and a field to ask the agent about the block, by voice too.
import { useState } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import { PRESENCE, type TPresenceState } from '@/next/ui/presence';
import { useVoice } from '@/next/bindings/use-voice';
import type { MachineId } from '@/next/protocol/v2';
import { DeckTextTools, type IDeckTextToolsProps } from '@/next/features/designly/deck/deck-toolbar';

/** The sheet's exit, ms (the board's 240 ms slide down). */
export const DECK_SHEET_EXIT_MS = 240;

export interface IEditSheetProps extends IDeckTextToolsProps {
  state: TPresenceState;
  machine: MachineId;
  n: number;
  onDone: () => void;
  /** Sends the words to the agent about the block; absent where the agent cannot be asked. */
  onAsk?: (text: string) => void;
}

export const EditSheet = ({ state, machine, n, onDone, onAsk, ...tools }: IEditSheetProps) => {
  const [text, setText] = useState('');
  const voice = useVoice(machine, text, setText);
  const send = () => {
    const words = text.trim();
    if (words === '' || !onAsk) return;
    onAsk(words);
    setText('');
  };
  return (
    <section
      className="hx-deck-esheet"
      data-closing={state === PRESENCE.closing ? '1' : undefined}
      role="dialog"
      aria-label={t('next.deck.sheets.editLabel', { label: tools.sel.label })}
    >
      <div className="hx-deck-grab" />
      <div className="hx-deck-es__h">
        <b>{tools.sel.label}</b>
        <span>{t('next.deck.stage.slide', { n })}</span>
        <button type="button" className="hx-btn" data-variant="primary" data-size="sm" onClick={onDone}>
          <span className="hx-btn__text">{t('next.deck.sheets.done')}</span>
        </button>
      </div>
      <div className="hx-deck-es__row">
        <DeckTextTools {...tools} sheet />
      </div>
      <form
        className="hx-deck-es__ask"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <input
          type="text"
          value={text}
          placeholder={t('next.deck.sheets.input')}
          aria-label={t('next.deck.mdock.askLabel')}
          enterKeyHint="send"
          onChange={(event) => setText(event.target.value)}
        />
        {(voice.onMic || voice.recording) && (
          <button
            type="button"
            className="hx-deck-foot-mic"
            data-on={voice.recording ? '1' : '0'}
            aria-label={t('next.deck.sheets.mic')}
            aria-pressed={voice.recording !== null}
            onClick={voice.recording ? voice.onFinishRecording : voice.onMic}
          >
            <Icon name={voice.recording ? 'square' : 'mic'} size="sm" />
          </button>
        )}
        <button
          type="submit"
          className="hx-sidechat__send"
          aria-label={t('next.deck.sheets.send')}
          disabled={!onAsk || text.trim() === ''}
        >
          <Icon name="arrow-up" size="sm" />
        </button>
      </form>
    </section>
  );
};
