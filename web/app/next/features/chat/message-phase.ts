// What a message of the person looks like while it goes out (spec §1, §12): pale «sending» at once, «takes longer
// than usual» after 3 s without a confirmation, and after 15 s it says it was not confirmed and offers Retry / Delete,
// so no message stays «sending» forever. Without a network it waits and says so. The store owns the state; this only
// reads it against the clock.
import { useEffect, useState } from 'react';
import type { LocalMessageState, Ms } from '@/next/features/chat/types';

export const SEND_SLOW_MS = 3000;
export const SEND_STUCK_MS = 15000;

export const MESSAGE_PHASE = {
  draft: 'draft',
  sending: 'sending',
  slow: 'slow',
  stuck: 'stuck',
  waitingNet: 'waiting-net',
  queued: 'queued',
  /** Typed into a working agent: in its queue, read at its next step. */
  handed: 'handed',
  sent: 'sent',
  failed: 'failed',
  cancelled: 'cancelled',
} as const;

export type TMessagePhase = (typeof MESSAGE_PHASE)[keyof typeof MESSAGE_PHASE];

/** The states in which the page still waits for the runtime to confirm the message. */
const isGoingOut = (state: LocalMessageState): boolean =>
  state.k === 'uploading' || state.k === 'submitting' || state.k === 'typing' || state.k === 'in-input';

/**
 * What to show for a message in `state` since `since`, at `now`. `handed`: the message is in the working agent's queue
 * — it waits for the agent's step, which may take minutes, so it is neither slow nor stuck.
 */
export const messagePhase = (
  state: LocalMessageState,
  since: Ms,
  now: Ms,
  offline: boolean,
  handed = false,
): TMessagePhase => {
  if (state.k === 'draft') return MESSAGE_PHASE.draft;
  if (state.k === 'queued') return MESSAGE_PHASE.queued;
  if (state.k === 'failed') return MESSAGE_PHASE.failed;
  if (state.k === 'cancelled') return MESSAGE_PHASE.cancelled;
  if (!isGoingOut(state)) return MESSAGE_PHASE.sent;
  if (handed && state.k === 'in-input') return MESSAGE_PHASE.handed;
  // Before the runtime has it, a lost network is the reason; once it types, the machine is.
  if (offline && (state.k === 'submitting' || state.k === 'uploading')) return MESSAGE_PHASE.waitingNet;
  const waited = now - since;
  // The runtime's own states (typing, in-input) have its terms: it moves them to failed{unconfirmed} by its deadline.
  // Only the page's own wait, before the runtime has the message, ends in «not confirmed» by the page's clock.
  const pageSide = state.k === 'submitting' || state.k === 'uploading';
  if (pageSide && waited >= SEND_STUCK_MS) return MESSAGE_PHASE.stuck;
  if (waited >= SEND_SLOW_MS) return MESSAGE_PHASE.slow;
  return MESSAGE_PHASE.sending;
};

/** In how many ms the phase of a waiting message changes by itself; null when only a new state changes it. */
export const nextPhaseIn = (
  state: LocalMessageState,
  since: Ms,
  now: Ms,
  offline: boolean,
  handed = false,
): number | null => {
  const phase = messagePhase(state, since, now, offline, handed);
  if (phase === MESSAGE_PHASE.sending) return since + SEND_SLOW_MS - now;
  if (phase === MESSAGE_PHASE.slow)
    return state.k === 'submitting' || state.k === 'uploading' ? since + SEND_STUCK_MS - now : null;
  return null;
};

/** The phase, re-read exactly when a threshold passes: one timer per waiting message, none for the rest. */
export const useMessagePhase = (
  state: LocalMessageState,
  since: Ms,
  offline: boolean,
  handed = false,
): TMessagePhase => {
  const [now, setNow] = useState(() => Date.now());
  const wait = nextPhaseIn(state, since, now, offline, handed);
  useEffect(() => {
    if (wait === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [wait]);
  return messagePhase(state, since, now, offline, handed);
};
