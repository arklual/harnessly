// The prompt box under an agent conversation: a growing text area, Enter sends, Shift+Enter breaks the line,
// and the round button sends or, while the agent works, stops it.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import ComposerSendButton, { SEND_KIND } from '@/components/agents/composer/composer-send-button';
import { agents } from '@/runtime/endpoints';
import { clearInputDraft, loadInputDraft, saveInputDraft } from '@/hooks/use-web-input';

const newMessageId = () =>
  crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface IAgentComposerProps {
  tabId: string;
  provider: 'claude' | 'codex';
  working: boolean;
}

export default function AgentComposer({ tabId, provider, working }: IAgentComposerProps) {
  const [text, setText] = useState(() => loadInputDraft(tabId));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const area = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => saveInputDraft(tabId, text), [tabId, text]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [text]);

  const send = async () => {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setError('');
    try {
      await agents.send(tabId, message, newMessageId());
      setText('');
      clearInputDraft(tabId);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не отправилось');
    } finally {
      setSending(false);
      area.current?.focus();
    }
  };

  const stop = () => void agents.interrupt(tabId).catch(() => {});

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  const showStop = working && !text.trim();
  return (
    <div className="agent-composer">
      <textarea
        ref={area}
        className="agent-prompt-editor tw-composer-editor"
        value={text}
        placeholder={working ? 'Сообщение уйдёт после текущего шага' : 'Напишите агенту'}
        rows={1}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="tw-cbar">
        <div className="tw-cbar-start">
          {error && <span className="text-xs text-[var(--t-danger)]">{error}</span>}
        </div>
        <div className="tw-cbar-end">
          <ComposerSendButton
            kind={showStop ? SEND_KIND.stop : SEND_KIND.send}
            disabled={!showStop && !text.trim()}
            busy={sending}
            codex={provider === 'codex'}
            onClick={showStop ? stop : () => void send()}
          />
        </div>
      </div>
    </div>
  );
}
