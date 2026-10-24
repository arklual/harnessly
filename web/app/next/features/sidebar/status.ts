import { t } from '@/next/i18n';
import { CHAT_STATUS, type TChatStatus } from '@/next/features/sidebar/types';

interface IStatusLook {
  icon: string;
  label: string;
}

/** The icon and the words of each status, as the design has them; `none` has neither. */
export const STATUS_LOOK: Record<Exclude<TChatStatus, 'none'>, IStatusLook> = {
  thinking: { icon: 'loader-circle', label: t('next.chatStatus.thinking') },
  background: { icon: 'loader-circle', label: t('next.chatStatus.background') },
  question: { icon: 'circle-question-mark', label: t('next.chatStatus.question') },
  perm: { icon: 'shield-question', label: t('next.chatStatus.perm') },
  plan: { icon: 'list-checks', label: t('next.chatStatus.plan') },
  done: { icon: 'circle', label: t('next.chatStatus.done') },
  failed: { icon: 'circle-alert', label: t('next.chatStatus.failed') },
  stopped: { icon: 'circle-stop', label: t('next.chatStatus.stopped') },
  'waiting-machine': { icon: 'pause', label: t('next.chatStatus.waitingMachine') },
};

// The parts of a v2 Conversation (protocol/v2.ts) the status reads; structural, so the store's type fits as it is.
type TAgentState =
  | { k: 'starting' | 'working' | 'unknown' | 'ready' | 'idle' | 'gone' }
  | { k: 'waiting-question' | 'waiting-permission' }
  | { k: 'stopped'; resumable?: boolean }
  | { k: 'launch-failed' };

export interface IStatusSource {
  state: TAgentState;
  gate: { kind: 'question' | 'permission' | 'plan' } | null;
  lastTurn: { status: 'live' | 'done' | 'interrupted' | 'failed'; endedAt: number | null } | null;
  seenAt: number;
  /** Background subagents still running; absent or 0 when none. */
  bgAgents?: number;
}

/**
 * The row's status from a v2 conversation and its machine's reach. What waits for the person comes first; a finished
 * turn shows only until it is read (`seenAt`), so the list does not fill with checkmarks.
 */
export const chatStatusOf = (conv: IStatusSource, machineOnline: boolean): TChatStatus => {
  const { state, gate, lastTurn, seenAt, bgAgents = 0 } = conv;
  const busy = state.k === 'working' || state.k === 'starting' || state.k === 'unknown';
  if (!machineOnline && busy) return CHAT_STATUS.waitingMachine;
  if (state.k === 'waiting-question') return CHAT_STATUS.question;
  if (state.k === 'waiting-permission') return gate?.kind === 'plan' ? CHAT_STATUS.plan : CHAT_STATUS.perm;
  if (state.k === 'working' || state.k === 'starting') return CHAT_STATUS.thinking;
  if (state.k === 'launch-failed') return CHAT_STATUS.failed;
  // Free at its prompt but waiting for its background agents: still at work, not finished and not to be read yet.
  if (bgAgents > 0 && (state.k === 'ready' || state.k === 'idle')) return CHAT_STATUS.background;
  const unread = lastTurn !== null && lastTurn.endedAt !== null && lastTurn.endedAt > seenAt;
  if (!unread) return CHAT_STATUS.none;
  if (lastTurn.status === 'failed') return CHAT_STATUS.failed;
  if (lastTurn.status === 'interrupted') return CHAT_STATUS.stopped;
  if (lastTurn.status === 'done') return CHAT_STATUS.done;
  return CHAT_STATUS.none;
};
