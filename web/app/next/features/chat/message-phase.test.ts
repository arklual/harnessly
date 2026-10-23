import { describe, expect, it } from 'vitest';
import {
  MESSAGE_PHASE,
  messagePhase,
  nextPhaseIn,
  SEND_SLOW_MS,
  SEND_STUCK_MS,
} from '@/next/features/chat/message-phase';

const since = 1_000_000;

describe('messagePhase', () => {
  it('is pale «sending» at once, «longer than usual» after 3 s, not confirmed after 15 s', () => {
    const state = { k: 'submitting' } as const;
    expect(messagePhase(state, since, since, false)).toBe(MESSAGE_PHASE.sending);
    expect(messagePhase(state, since, since + SEND_SLOW_MS - 1, false)).toBe(MESSAGE_PHASE.sending);
    expect(messagePhase(state, since, since + SEND_SLOW_MS, false)).toBe(MESSAGE_PHASE.slow);
    expect(messagePhase(state, since, since + SEND_STUCK_MS, false)).toBe(MESSAGE_PHASE.stuck);
  });

  it('waits for the network before the runtime has the message, not after', () => {
    expect(messagePhase({ k: 'submitting' }, since, since + 60_000, true)).toBe(MESSAGE_PHASE.waitingNet);
    expect(messagePhase({ k: 'typing' }, since, since, true)).toBe(MESSAGE_PHASE.sending);
  });

  it('keeps final states whatever the clock says', () => {
    expect(messagePhase({ k: 'draft' }, since, since + SEND_STUCK_MS, false)).toBe(MESSAGE_PHASE.draft);
    expect(messagePhase({ k: 'queued' } as never, since, since + SEND_STUCK_MS, false)).toBe(
      MESSAGE_PHASE.queued,
    );
    expect(messagePhase({ k: 'failed' } as never, since, since, false)).toBe(MESSAGE_PHASE.failed);
  });
});

describe('nextPhaseIn', () => {
  it('names the next threshold, and none once nothing changes by time', () => {
    const state = { k: 'submitting' } as const;
    expect(nextPhaseIn(state, since, since + 1000, false)).toBe(SEND_SLOW_MS - 1000);
    expect(nextPhaseIn(state, since, since + SEND_SLOW_MS + 500, false)).toBe(
      SEND_STUCK_MS - SEND_SLOW_MS - 500,
    );
    expect(nextPhaseIn(state, since, since + SEND_STUCK_MS, false)).toBeNull();
    expect(nextPhaseIn(state, since, since, true)).toBeNull();
  });
});
