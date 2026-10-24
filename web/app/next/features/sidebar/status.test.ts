import { describe, expect, it } from 'vitest';
import { chatStatusOf, type IStatusSource } from '@/next/features/sidebar/status';
import { CHAT_STATUS } from '@/next/features/sidebar/types';

const base: IStatusSource = { state: { k: 'ready' }, gate: null, lastTurn: null, seenAt: 100 };

describe('chatStatusOf', () => {
  it('shows what waits for the person before anything else', () => {
    expect(chatStatusOf({ ...base, state: { k: 'waiting-question' } }, true)).toBe(CHAT_STATUS.question);
    expect(chatStatusOf({ ...base, state: { k: 'waiting-permission' }, gate: { kind: 'plan' } }, true)).toBe(
      CHAT_STATUS.plan,
    );
    expect(
      chatStatusOf({ ...base, state: { k: 'waiting-permission' }, gate: { kind: 'permission' } }, true),
    ).toBe(CHAT_STATUS.perm);
  });

  it('a working agent on a machine that does not answer waits for the machine', () => {
    expect(chatStatusOf({ ...base, state: { k: 'working' } }, true)).toBe(CHAT_STATUS.thinking);
    expect(chatStatusOf({ ...base, state: { k: 'working' } }, false)).toBe(CHAT_STATUS.waitingMachine);
  });

  it('a finished turn shows only until it is read', () => {
    const done = { ...base, lastTurn: { status: 'done' as const, endedAt: 200 } };
    expect(chatStatusOf(done, true)).toBe(CHAT_STATUS.done);
    expect(chatStatusOf({ ...done, seenAt: 200 }, true)).toBe(CHAT_STATUS.none);
    expect(chatStatusOf({ ...done, lastTurn: { status: 'failed', endedAt: 200 } }, true)).toBe(
      CHAT_STATUS.failed,
    );
    expect(chatStatusOf({ ...done, lastTurn: { status: 'interrupted', endedAt: 200 } }, true)).toBe(
      CHAT_STATUS.stopped,
    );
  });

  it('a chat that waits for its background agents is at work, not finished or read', () => {
    const waiting = {
      ...base,
      bgAgents: 2,
      lastTurn: { status: 'done' as const, endedAt: 200 },
    };
    expect(chatStatusOf(waiting, true)).toBe(CHAT_STATUS.background);
    expect(chatStatusOf({ ...waiting, state: { k: 'idle' } }, true)).toBe(CHAT_STATUS.background);
    // Even read: it does not turn into «quiet» while the agents work.
    expect(chatStatusOf({ ...waiting, seenAt: 300 }, true)).toBe(CHAT_STATUS.background);
    // What the person must answer comes first; a working agent is plainly working.
    expect(chatStatusOf({ ...waiting, state: { k: 'waiting-question' } }, true)).toBe(CHAT_STATUS.question);
    expect(chatStatusOf({ ...waiting, state: { k: 'working' } }, true)).toBe(CHAT_STATUS.thinking);
    // Once the agents have reported, the finished answer shows as unread again.
    expect(chatStatusOf({ ...waiting, bgAgents: 0 }, true)).toBe(CHAT_STATUS.done);
    expect(chatStatusOf({ ...waiting, bgAgents: undefined, seenAt: 300 }, true)).toBe(CHAT_STATUS.none);
  });
});
