import { describe, expect, it } from 'vitest';
import { recentChats } from '@/next/features/header/chats-sheet';
import type { ISidebarChat } from '@/next/features/sidebar/types';

const chat = (id: string, title: string, lastPromptAt: number) =>
  ({ id, title, lastPromptAt }) as ISidebarChat;

describe('recentChats', () => {
  const chats = [chat('a', 'Отчёт по продажам', 1), chat('b', 'Шапка телефона', 3), chat('c', 'Отчёт за неделю', 2)];

  it('lists the newest first', () => {
    expect(recentChats(chats, '', null).map((c) => c.id)).toEqual(['b', 'c', 'a']);
  });

  it('finds by every word of the query, in any case', () => {
    expect(recentChats(chats, 'отчёт НЕДЕЛЮ', null).map((c) => c.id)).toEqual(['c']);
  });

  it('keeps the open chat when it is older than the recent ones', () => {
    const many = Array.from({ length: 40 }, (_, i) => chat(`n${i}`, `Чат ${i}`, 100 + i));
    const list = recentChats([...many, chat('old', 'Старый', 0)], '', 'old');
    expect(list[0].id).toBe('old');
    expect(list).toHaveLength(30);
  });

  it('leaves out chats an agent delegated, unless one is open', () => {
    const sub = { ...chat('s', 'Подчат', 9), parentId: 'b' } as ISidebarChat;
    expect(recentChats([...chats, sub], '', null).map((c) => c.id)).toEqual(['b', 'c', 'a']);
    expect(recentChats([...chats, sub], '', 's').map((c) => c.id)).toEqual(['s', 'b', 'c', 'a']);
  });
});
