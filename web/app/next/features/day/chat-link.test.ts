import { describe, expect, it } from 'vitest';
import { chatOf } from '@/next/features/day/chat-link';

const HUB = 'https://hub.example.com';

describe("the agent's chat a thing names", () => {
  it('takes the id of the conversation', () => {
    expect(chatOf({ chat: 'tab-abc' }, HUB)).toBe('tab-abc');
    expect(chatOf({ run: { chat: 'tab-run' } }, HUB)).toBe('tab-run');
  });

  it('takes the address of a chat of this hub', () => {
    expect(chatOf({ run: { url: `${HUB}/c/tab-abc?pane=1` } }, HUB, '/')).toBe('tab-abc');
    expect(chatOf({ url: '/c/tab-xyz' }, HUB, '/')).toBe('tab-xyz');
  });

  it("takes the hub's address of a machine's chat only on that machine's page", () => {
    const url = `${HUB}/?c=${encodeURIComponent('agent:m1:tab-abc')}`;
    expect(chatOf({ url }, HUB, '/m/m1/')).toBe('tab-abc');
    expect(chatOf({ url }, HUB, '/m/m2/')).toBeNull();
  });

  it('opens nothing for another hub, another page or a broken name', () => {
    expect(chatOf({ url: 'https://other.example.com/c/tab-abc' }, HUB, '/')).toBeNull();
    expect(chatOf({ url: `${HUB}/settings` }, HUB, '/')).toBeNull();
    expect(chatOf({ chat: 'not a chat' }, HUB)).toBeNull();
    expect(chatOf({}, HUB, '/')).toBeNull();
  });
});
