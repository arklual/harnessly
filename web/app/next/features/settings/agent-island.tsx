// The agent of the Settings window (the design's .isle): the chat's own field at the bottom of the page (the host gives
// it, bindings/screen-composer), and over it what the agent answered — what it changed, from what to what, with the way
// back. What the agent asks before it changes anything is asked over the field by the field itself, as in a chat.
import type { ReactNode } from 'react';
import { t } from '@/next/i18n';
import { Button } from '@/next/ui/button';
import Icon from '@/next/ui/icon';

export const ISLAND = {
  idle: 'idle',
  thinking: 'thinking',
  done: 'done',
  failed: 'failed',
} as const;
export type TIslandPhase = (typeof ISLAND)[keyof typeof ISLAND];

export interface IIslandChange {
  id: string;
  title: string;
  was: string;
  now: string;
  busy: boolean;
  onUndo: () => void;
}

interface IAgentIslandProps {
  phase: TIslandPhase;
  /** What the agent said, or why it did not answer. */
  text: string;
  changes: readonly IIslandChange[];
  /** The card over the field is leaving. */
  closing: boolean;
  /** What to ask for, offered under an empty field; a press puts the words into the field. */
  suggestions: readonly string[];
  onSuggest: (text: string) => void;
  /** The field: the chat's composer. */
  field: ReactNode;
  onDismiss: () => void;
  /** Opens the agent's chat; absent while there is none. */
  onOpenChat?: () => void;
}

const AgentIsland = ({
  phase,
  text,
  changes,
  closing,
  suggestions,
  onSuggest,
  field,
  onDismiss,
  onOpenChat,
}: IAgentIslandProps) => {
  return (
    <div className="hx-isle">
      {phase === ISLAND.thinking && (
        <div className="hx-isle__reply" role="status">
          <span className="hx-isle__think">
            <Icon name="loader-circle" size="sm" />
            {t('next.settings.agentIsle.thinking')}
          </span>
        </div>
      )}
      {(phase === ISLAND.done || phase === ISLAND.failed) && (
        <div className="hx-isle__reply" data-state={closing ? 'closing' : undefined} role="status">
          <div className="hx-isle__text">{text}</div>
          {changes.map((change) => (
            <div key={change.id} className="hx-isle__diff">
              <span className="hx-isle__diff-title">{change.title}</span>
              <s>{change.was}</s>
              <Icon name="arrow-right" size="sm" />
              <b>{change.now}</b>
              <Button size="sm" variant="ghost" icon="undo-2" busy={change.busy} onClick={change.onUndo}>
                {t('next.settingsChanges.undo')}
              </Button>
            </div>
          ))}
          <div className="hx-isle__acts">
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              {t('next.settings.agentIsle.ok')}
            </Button>
            {phase === ISLAND.failed && onOpenChat && (
              <Button size="sm" variant="ghost" onClick={onOpenChat}>
                {t('next.settings.agentIsle.openChat')}
              </Button>
            )}
          </div>
        </div>
      )}
      {field}
      {suggestions.length > 0 && (
        <div className="hx-isle__sugg">
          {suggestions.map((words) => (
            <button key={words} type="button" onClick={() => onSuggest(words)}>
              {words}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default AgentIsland;
