// Messages written while the agent works, over the field (as in Codex): each goes when the agent finishes its turn
// (⌃↵ in the field types one into the turn instead), the pencil takes it back into the field, the bin takes it out.
// A queue paused by a stop waits for «Continue sending»; one held by the limit says so; one that could not go says why
// and offers Retry. Every press waits for the runtime's answer.
import AttachmentThumb from '@/next/ui/attachment-thumb';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { MessageFailure } from '@/next/features/chat/types';
import type { QueuePause, QueueRow } from '@/next/features/composer/types';
import { boxOf, markEdit, noteExit, rowStands } from '@/next/ui/flight';
import Icon, { type TIconName } from '@/next/ui/icon';
import { PRESENCE, useLeavingList, usePresence } from '@/next/ui/presence';
import Tooltip from '@/next/ui/tooltip';
import usePending, { isBusy, PENDING } from '@/next/ui/use-pending';
import { t } from '@/next/i18n';

/** A row folds away, and the whole stack when its last row goes, as long as hx-fold in composer.css. */
const ROW_EXIT_MS = 320;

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
  const mainRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => rowStands(row.clientId), [row.clientId]);
  // Where the words stood when the row went: a bubble that takes the message into the feed flies out of this place.
  useLayoutEffect(() => {
    if (leaving && mainRef.current) noteExit(row.clientId, boxOf(mainRef.current), row.text);
  }, [leaving, row.clientId, row.text]);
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
      <span ref={mainRef} className="hx-queue__main">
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
            onClick={() => {
              // The words go back down into the field: it is told where they stood.
              if (mainRef.current) markEdit(boxOf(mainRef.current), row.text);
              action.run('edit', () => onEdit(row.clientId));
            }}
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

/** The rows as the stack draws them: each in its own fold, so it opens and closes by its height and the rest move. */
const Stack = ({ props, closing }: { props: IQueueProps; closing: boolean }) => {
  const list = useLeavingList(props.rows, (row) => row.clientId, ROW_EXIT_MS);
  // The rows that were there when the stack opened come with it; only the ones that join later open by themselves.
  const [together] = useState(() => new Set(props.rows.map((row) => row.clientId)));
  return (
    <div className="hx-qfold" data-state={closing ? PRESENCE.closing : undefined}>
      <div className="hx-qfold__in">
        <div className="hx-queue" role="list" aria-label={t('next.queue.label')}>
          {list.map(({ item, leaving }, index) => (
            <div
              key={item.clientId}
              className="hx-queue__slot"
              data-fresh={!together.has(item.clientId) || undefined}
              data-leaving={leaving || undefined}
            >
              <div className="hx-queue__clip">
                <Row
                  row={item}
                  state={rowState(item, props.paused !== null, props.waitingLimit)}
                  first={index === 0}
                  leaving={leaving}
                  props={props}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const Queue = (props: IQueueProps) => {
  // The stack is there while it has rows and folds away when the last one has gone.
  const { value, state } = usePresence(props.rows.length > 0 ? true : null, ROW_EXIT_MS);
  if (value === null) return null;
  return <Stack props={props} closing={state === PRESENCE.closing} />;
};

export default memo(Queue);
