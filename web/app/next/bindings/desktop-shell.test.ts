import { describe, expect, it } from 'vitest';
import { TRAY_CHATS, trayStatusOf } from '@/next/bindings/desktop-shell';
import { openClicked } from '@/next/bindings/notices';
import { CHAT_STATUS, type ISidebarChat, type TChatStatus } from '@/next/features/sidebar/types';

const chat = (id: string, status: TChatStatus, lastActivityAt = 0): ISidebarChat =>
  ({ id, title: `Chat ${id}`, status, lastActivityAt }) as ISidebarChat;

describe('the menu-bar status of the desktop shell (HRN-1899)', () => {
  it('counts the chats at work and the ones waiting for the person, and lists the waiting ones first', () => {
    const status = trayStatusOf([
      chat('tab-1', CHAT_STATUS.thinking, 5),
      chat('tab-2', CHAT_STATUS.done, 9),
      chat('tab-3', CHAT_STATUS.perm, 1),
      chat('tab-4', CHAT_STATUS.background, 7),
      chat('tab-5', CHAT_STATUS.none, 10),
      chat('tab-6', CHAT_STATUS.question, 3),
    ]);
    expect(status.working).toBe(2);
    expect(status.waiting).toBe(2);
    expect(status.chats.map((c) => [c.id, c.state])).toEqual([
      ['tab-6', 'waiting'],
      ['tab-3', 'waiting'],
      ['tab-4', 'working'],
      ['tab-1', 'working'],
      ['tab-2', 'done'],
    ]);
  });

  it('keeps the list short', () => {
    const many = Array.from({ length: 20 }, (_, i) => chat(`tab-${i}`, CHAT_STATUS.thinking, i));
    const status = trayStatusOf(many);
    expect(status.working).toBe(20);
    expect(status.chats).toHaveLength(TRAY_CHATS);
    expect(status.chats[0]?.id).toBe('tab-19');
  });
});

describe("a click on the shell's notification", () => {
  it('opens its chat, else the page it was about', () => {
    const opened: string[] = [];
    const assigned: string[] = [];
    const open = (id: string) => opened.push(id);
    const assign = (url: string) => assigned.push(url);
    openClicked({ chat: 'tab-7', url: '/x' }, open, assign);
    openClicked({ url: 'https://hub.example.com/d/1' }, open, assign);
    openClicked({}, open, assign);
    openClicked(null, open, assign);
    expect(opened).toEqual(['tab-7']);
    expect(assigned).toEqual(['https://hub.example.com/d/1']);
  });
});
