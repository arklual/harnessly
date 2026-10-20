// The agent of this conversation is not running (it exited, or the machine restarted): its session can go on.
import { Play } from 'lucide-react';
import { BUTTON_SIZE, BUTTON_VARIANT, TwButton } from '@/components/agents/ui';

interface ISessionEndedProps {
  provider: 'claude' | 'codex';
  starting: boolean;
  error: string | null;
  canResume: boolean;
  onResume: () => void;
}

export default function SessionEnded({ provider, starting, error, canResume, onResume }: ISessionEndedProps) {
  const name = provider === 'codex' ? 'Codex' : 'Claude';
  return (
    <div className="tw-tui-mirror" role="status">
      <div className="tw-tui-mirror-head">
        <span className="tw-tui-mirror-eyebrow">{name} не запущен</span>
        <span className="tw-tui-mirror-title">
          {canResume ? 'Продолжите разговор с того же места' : 'У этого разговора ещё нет сессии'}
        </span>
      </div>
      {error && <p className="tw-tui-mirror-error">{error}</p>}
      {canResume && (
        <div className="tw-tui-mirror-foot">
          <TwButton
            size={BUTTON_SIZE.sm}
            variant={BUTTON_VARIANT.primary}
            icon={<Play />}
            pending={starting}
            onClick={onResume}
          >
            Продолжить
          </TwButton>
        </div>
      )}
    </div>
  );
}
