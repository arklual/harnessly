// The bottom of the assistant's screen (HRN-1867): a rounded field that grows with the text (Enter sends, Shift+Enter
// is a new line) and, on its right, the voice button the voice layer puts there and the send button. Typed text goes
// to the handler the voice registered (store.ts).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { sendAssistantText, useAssistantVoiceSlot } from '@/next/features/assistant/store';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';

interface IComposerProps {
  /** The voice button; empty by default. */
  voice?: ReactNode;
  /** A text to put into the field (a suggestion that is to be finished by the person); `n` makes the same text count again. */
  fill?: { text: string; n: number } | null;
}

export const AssistantComposer = ({ voice: own = null, fill = null }: IComposerProps) => {
  const registered = useAssistantVoiceSlot();
  const voice = own ?? registered;
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const has = text.trim().length > 0;

  // A new suggestion to finish: take its text during the render (no effect needed), focus after.
  const [seenFill, setSeenFill] = useState(fill);
  if (fill !== seenFill) {
    setSeenFill(fill);
    if (fill) setText(fill.text);
  }
  useEffect(() => {
    if (fill) field.current?.focus();
  }, [fill]);

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    void sendAssistantText(value);
  };
  return (
    <form
      className="hx-asst-composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="hx-asst-composer__box">
        <textarea
          ref={field}
          className="hx-asst-composer__field"
          rows={1}
          value={text}
          placeholder={t('next.assistant.placeholder')}
          aria-label={t('next.assistant.placeholder')}
          enterKeyHint="send"
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {voice && <span className="hx-asst-composer__voice">{voice}</span>}
        {(has || !voice) && (
          <button
            type="submit"
            className="hx-asst-composer__send"
            disabled={!has}
            aria-label={t('next.assistant.send')}
          >
            <Icon name="arrow-up" />
          </button>
        )}
      </div>
    </form>
  );
};

export default AssistantComposer;
