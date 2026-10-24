// Messages written while the agent works, over the field (as in Codex): each goes when the agent finishes its turn
// (⌃↵ in the field types one into the turn instead), the pencil takes it back into the field, the bin takes it out.
// A queue paused by a stop waits for «Continue sending»; one held by the limit says so; one that could not go says why
// and offers Retry. Every press waits for the runtime's answer.
import AttachmentThumb from '@/next/ui/attachment-thumb';
import { memo } from 'react';
import type { MessageFailure } from '@/next/features/chat/types';
import type { QueuePause, QueueRow } from '@/next/features/composer/types';
import Icon, { type TIconName } from '@/next/ui/icon';
import { useLeavingList } from '@/next/ui/presence';
import Tooltip from '@/next/ui/tooltip';
import usePending, { isBusy, PENDING } from '@/next/ui/use-pending';
import { t } from '@/next/i18n';

const ROW_EXIT_MS = 220;

type TRowState = 'queued' | 'paused' | 'limit' | 'sending' | 'failed';

const ICONS: Record<TRowState, TIconName> = {
  queued: 'list-end',
  paused: 'pause',
  limit: 'clock',
  sending: 'loader-circle',
  failed: 'circle-alert',
};

const FAILURE_KEYS: Partial<Record<MessageFailure, string>> = {
  'launch-failed': 'next.queue.failLaunch',
  'agent-gone': 'next.queue.failGone',
  'stuck-in-input': 'next.queue.failStuck',
};

const rowState = (row: QueueRow, paused: boolean, limit: boolean): TRowState => {
  const k = row.state.k;
  if (k === 'failed') return 'failed';
  if (k === 'submitting' || k === 'typing' || k === 'in-input' || k === 'uploading') return 'sending';
  // A message typed into the turn does not wait for its end: it is on its way to the agent, whoever holds it.
  if (row.steer) return 'sending';
  if (paused) return 'paused';
  if (limit) return 'limit';
  return 'queued';
};

interface IQueueProps {
  rows: QueueRow[];
  paused: QueuePause | null;
  /** The subscription's limit holds the queue until it is back. */
  waitingLimit: boolean;
  onRemove: (clientId: string) => Promise<unknown>;
  /** Takes the message out of the queue and its text back into the field. */
  onEdit?: (clientId: string) => Promise<unknown>;
  /** Sends the message right now: into the running turn, or first in line. */
  onSendNow?: (clientId: string) => Promise<unknown>;
  onResume: () => Promise<unknown>;
  onRetry: (clientId: string) => Promise<unknown>;
}

const Row = ({
  row,
  state,
  first,
  leaving,
  props,
}: {
  row: QueueRow;
  state: TRowState;
  first: boolean;
  leaving: boolean;
  props: IQueueProps;
}) => {
  const action = usePending<'remove' | 'resume' | 'retry' | 'edit' | 'now'>();
  const busy = isBusy(action.phase);
  const { onEdit, onSendNow } = props;
  let note = '';
  if (state === 'paused') note = t('next.queue.paused');
  if (state === 'limit') note = t('next.queue.limit');
  if (state === 'sending') note = row.handed ? t('next.message.handed') : t('next.queue.sending');
  if (state === 'failed' && row.state.k === 'failed')
    note = t(FAILURE_KEYS[row.state.code] ?? 'next.queue.failed');
  if (action.phase === PENDING.failed) note = t('next.queue.actionFailed');
  if (action.phase === PENDING.slow) note = t('next.queue.slow');
  return (
    <div
      className="hx-queue__row"
      role="listitem"
      data-st={state === 'queued' ? undefined : state}
      data-leaving={leaving || undefined}
      data-busy={busy || undefined}
    >
      <Icon name={ICONS[state]} size="sm" className="hx-queue__ic" />
      <span className="hx-queue__main">
        <span className="hx-queue__text">{row.text || t('next.queue.attachmentsOnly')}</span>
        {note && <span className="hx-queue__note">{note}</span>}
      </span>
      {row.attachments.length > 0 && (
        <span className="hx-queue__files">
          {row.attachments.map((file) => (
            <span key={file.id} title={file.name}>
              <AttachmentThumb item={file} className="hx-queue__file" />
            </span>
          ))}
        </span>
      )}
      {state === 'paused' && first && (
        <button
          type="button"
          className="hx-queue__steer"
          data-busy={(busy && action.key === 'resume') || undefined}
          disabled={busy}
          onClick={() => action.run('resume', props.onResume)}
        >
          <Icon name="play" size="sm" />
          {t('next.queue.resume')}
          <span className="hx-spin" aria-hidden="true" />
        </button>
      )}
      {state === 'failed' && (
        <button
          type="button"
          className="hx-queue__steer"
          data-busy={(busy && action.key === 'retry') || undefined}
          disabled={busy}
          onClick={() => action.run('retry', () => props.onRetry(row.clientId))}
        >
          <Icon name="rotate-ccw" size="sm" />
          {t('next.queue.retry')}
          <span className="hx-spin" aria-hidden="true" />
        </button>
      )}
      {state === 'queued' && onSendNow && (
        <Tooltip label={t('next.queue.sendNow')}>
          <button
            type="button"
            className="hx-queue__del"
            data-act="now"
            aria-label={t('next.queue.sendNow')}
            data-busy={(busy && action.key === 'now') || undefined}
            disabled={busy}
            onClick={() => action.run('now', () => onSendNow(row.clientId))}
          >
            <Icon name="arrow-up" size="sm" />
            <span className="hx-spin" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
      {state === 'queued' && onEdit && (
        <Tooltip label={t('next.queue.edit')}>
          <button
            type="button"
            className="hx-queue__del"
            data-act="edit"
            aria-label={t('next.queue.edit')}
            data-busy={(busy && action.key === 'edit') || undefined}
            disabled={busy}
            onClick={() => action.run('edit', () => onEdit(row.clientId))}
          >
            <Icon name="pencil" size="sm" />
            <span className="hx-spin" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
      {state !== 'sending' && (
        <Tooltip label={t('next.queue.remove')}>
          <button
            type="button"
            className="hx-queue__del"
            aria-label={t('next.queue.remove')}
            data-busy={(busy && action.key === 'remove') || undefined}
            disabled={busy}
            onClick={() => action.run('remove', () => props.onRemove(row.clientId))}
          >
            <Icon name="trash-2" size="sm" />
            <span className="hx-spin" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    </div>
  );
};

const Queue = (props: IQueueProps) => {
  const list = useLeavingList(props.rows, (row) => row.clientId, ROW_EXIT_MS);
  if (list.length === 0) return null;
  return (
    <div className="hx-queue" role="list" aria-label={t('next.queue.label')}>
      {list.map(({ item, leaving }, index) => (
        <Row
          key={item.clientId}
          row={item}
          state={rowState(item, props.paused !== null, props.waitingLimit)}
          first={index === 0}
          leaving={leaving}
          props={props}
        />
      ))}
    </div>
  );
};

export default memo(Queue);
