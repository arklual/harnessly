// One turn of the agent (Sergey's decisions): live, its work is open and the «Now» block runs under it; finished, the
// work folds into «Worked 4 min · 12 actions» with the answer below, and the files it made stay at the bottom. A turn
// that ended without an answer says how: «Turn interrupted» with the reason and Continue / Retry turn, or «Stopped by
// you».
import { memo, useEffect, useState, type ReactNode } from 'react';
import { useSeen } from '@/next/ui/presence';
import Md from '@/next/features/chat/md';
import NowBlock from '@/next/features/chat/now';
import Steps from '@/next/features/chat/steps';
import SubsBlock from '@/next/features/subagents/subs-block';
import UserMessage from '@/next/features/chat/user-message';
import type { FileOp, TurnFailureCode, TurnItem } from '@/next/features/chat/types';
import Icon from '@/next/ui/icon';
import { Skeleton, useDelayed } from '@/next/ui/skeleton';
import Spinner from '@/next/ui/spinner';
import usePending, { isBusy, PENDING } from '@/next/ui/use-pending';
import { plural, t } from '@/next/i18n';
import { clock, duration } from '@/next/i18n/format';

const FAILURE_KEYS: Record<TurnFailureCode, string> = {
  'api-error': 'next.turnEnd.apiError',
  'rate-limit': 'next.turnEnd.rateLimit',
  'context-overflow': 'next.turnEnd.contextOverflow',
  'agent-exited': 'next.turnEnd.agentExited',
  unknown: 'next.turnEnd.unknown',
};

const OP_KEYS: Record<FileOp, string> = {
  created: 'next.files.created',
  edited: 'next.files.edited',
  read: 'next.files.read',
};

export interface ITurnHandlers {
  onToggle: (turnId: string) => void;
  /** Loads a finished turn's steps; resolves true once they are in the store, false when the load failed. */
  onLoadSteps?: (turnId: string) => Promise<boolean>;
  onOpenFile?: (path: string) => void;
  onContinueTurn: (turnId: string) => Promise<unknown>;
  onRetryTurn: (turnId: string) => Promise<unknown>;
  onRetryMessage: (clientId: string) => Promise<unknown>;
  onDeleteMessage: (clientId: string) => Promise<unknown>;
  /** A refused message sent again, as a new one; the refused one goes. */
  onResendMessage?: (clientId: string) => Promise<unknown>;
  renderGate?: (permissionId: string) => ReactNode;
}

const TurnEnd = ({ item, handlers }: { item: TurnItem; handlers: ITurnHandlers }) => {
  const action = usePending<'continue' | 'retry'>();
  const { turn } = item;
  const busy = isBusy(action.phase);
  if (turn.status === 'interrupted') {
    const at = turn.endedAt === null ? '' : ` · ${clock(turn.endedAt)}`;
    return (
      <div className="hx-turnend" data-kind="stopped" role="status">
        <Icon name="circle-stop" size="sm" className="hx-turnend__ic" />
        <span className="hx-turnend__text">
          <span className="hx-turnend__title">{t('next.turnEnd.stopped') + at}</span>
          {item.endNote && <span className="hx-turnend__why">{item.endNote}</span>}
        </span>
      </div>
    );
  }
  if (turn.status !== 'failed') return null;
  const code = turn.failure?.code ?? 'unknown';
  const why = turn.failure?.detail
    ? `${t(FAILURE_KEYS[code])}: ${turn.failure.detail}`
    : t(FAILURE_KEYS[code]);
  return (
    <div className="hx-turnend" data-kind="failed" role="status">
      <Icon name="circle-alert" size="sm" className="hx-turnend__ic" />
      <span className="hx-turnend__text">
        <span className="hx-turnend__title">{t('next.turnEnd.failed')}</span>
        <span className="hx-turnend__why">
          {action.phase === PENDING.failed ? t('next.turnEnd.actionFailed') : why}
        </span>
      </span>
      <span className="hx-turnend__acts">
        <button
          type="button"
          className="hx-btn"
          data-size="sm"
          data-busy={(busy && action.key === 'continue') || undefined}
          disabled={busy}
          onClick={() => action.run('continue', () => handlers.onContinueTurn(turn.id))}
        >
          <span>{t('next.turnEnd.continue')}</span>
          <Spinner />
        </button>
        <button
          type="button"
          className="hx-btn"
          data-size="sm"
          data-variant="ghost"
          data-busy={(busy && action.key === 'retry') || undefined}
          disabled={busy}
          onClick={() => action.run('retry', () => handlers.onRetryTurn(turn.id))}
        >
          <span>{t('next.turnEnd.retry')}</span>
          <Spinner />
        </button>
      </span>
    </div>
  );
};

const StepsLoading = () =>
  useDelayed(true) ? (
    <div className="hx-work__loading" role="status" aria-label={t('next.work.loading')}>
      <Skeleton />
      <Skeleton />
    </div>
  ) : null;

const Files = ({ item, onOpen }: { item: TurnItem; onOpen?: (path: string) => void }) => {
  const files = item.turn.files.filter((file) => file.op !== 'read');
  if (files.length === 0) return null;
  return (
    <div className="hx-files">
      {files.map((file, index) => {
        const slash = file.path.lastIndexOf('/');
        return (
          <div
            key={file.path}
            className="hx-file"
            data-j={index}
            data-open={onOpen ? 'true' : undefined}
            role={onOpen ? 'button' : undefined}
            tabIndex={onOpen ? 0 : undefined}
            onClick={onOpen ? () => onOpen(file.path) : undefined}
            onKeyDown={
              onOpen
                ? (event) => {
                    if (event.key === 'Enter') onOpen(file.path);
                  }
                : undefined
            }
          >
            <span className="hx-file__ico" data-tone={file.op === 'created' ? 'accent' : undefined}>
              <Icon name={file.op === 'created' ? 'file-plus' : 'file-pen'} />
            </span>
            <span className="hx-file__text">
              <span className="hx-file__name">{file.path.slice(slash + 1)}</span>
              <span className="hx-file__meta">
                {t(OP_KEYS[file.op])}
                {slash > 0 && ` · ${file.path.slice(0, slash)}`}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
};

interface ITurnViewProps {
  item: TurnItem;
  open: boolean;
  machineName: string;
  handlers: ITurnHandlers;
}

const TurnView = ({ item, open, machineName, handlers }: ITurnViewProps) => {
  const { turn, steps } = item;
  const live = turn.status === 'live';
  // The messages steered into the turn: among its steps while it works; once it is folded they stay in view under it.
  const steered = steps?.filter((entry) => entry.t === 'user') ?? [];
  const worked = steps?.filter((entry) => entry.t !== 'user') ?? [];
  const expanded = live || open;
  const seen = useSeen(expanded);
  // A turn whose steps loaded empty has nothing to unfold: no «0 actions» header over a skeleton that never fills.
  const [loadedEmpty, setLoadedEmpty] = useState(false);
  const hasWork = live
    ? (steps?.length ?? 0) > 0
    : (turn.stepCount - (item.woke ? 1 : 0) > 0 && !loadedEmpty) || worked.length > 0;
  const toggle = () => handlers.onToggle(turn.id);
  // Steps load whenever the turn is unfolded without them: by a tap, or open from the start (the last turn).
  const { onLoadSteps } = handlers;
  const needSteps = expanded && hasWork && steps === null;
  useEffect(() => {
    if (!needSteps || !onLoadSteps) return;
    let gone = false;
    void onLoadSteps(turn.id).then((loaded) => {
      if (loaded && !gone) setLoadedEmpty(true);
    });
    return () => {
      gone = true;
    };
  }, [needSteps, onLoadSteps, turn.id]);
  let label = '';
  if (!live && turn.toolCount === 0) label = t('next.work.thought', { time: duration(turn.durationMs ?? 0) });
  else if (!live) {
    label = t('next.work.folded', {
      time: duration(turn.durationMs ?? 0),
      actions: plural(turn.toolCount, 'next.work.actions'),
    });
  }
  return (
    <>
      <div className="hx-msg" data-kind="turn">
        {turn.author.role && (
          <div className="hx-author">
            <span className="hx-author__name">{t(`next.agent.${turn.author.provider}`)}</span>
            <span className="hx-author__role">{turn.author.role}</span>
          </div>
        )}
        {item.woke && <SubsBlock agents={[item.woke]} />}
        {hasWork && (
          <div className="hx-work" data-live={live || undefined} aria-expanded={expanded}>
            {!live && (
              <button type="button" className="hx-work__head" aria-expanded={expanded} onClick={toggle}>
                <span>{label}</span>
                <Icon name="chevron-right" size="sm" className="hx-work__chev" />
              </button>
            )}
            <div className="hx-work__body">
              <div>
                {seen && (
                  <div className="hx-work__inner">
                    {steps === null ? (
                      <StepsLoading />
                    ) : (
                      <Steps steps={steps} live={live} renderGate={handlers.renderGate} />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {live && (
          <NowBlock
            now={item.now}
            startedAt={turn.startedAt}
            wait={item.wait}
            machineName={machineName}
            steps={seen ? steps : null}
          />
        )}
        {!live &&
          steered.map((entry) => (
            <UserMessage
              key={entry.id}
              text={entry.text}
              attachments={entry.attachments}
              outgoing={null}
              own={entry.clientId !== null}
              steered
              offline={false}
              onRetry={handlers.onRetryMessage}
              onResend={handlers.onResendMessage}
              onDelete={handlers.onDeleteMessage}
            />
          ))}
        {item.answer && <Md md={item.answer.md} />}
        <Files item={item} onOpen={handlers.onOpenFile} />
        <TurnEnd item={item} handlers={handlers} />
      </div>
    </>
  );
};

export default memo(TurnView);
