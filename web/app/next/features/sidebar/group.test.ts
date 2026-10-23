import { describe, expect, it } from 'vitest';
import { DAY_GROUP, dayGroupOf, sectionsOf } from '@/next/features/sidebar/group';
import { CHAT_STATUS, type ISidebarChat } from '@/next/features/sidebar/types';

const NOW = new Date(2026, 9, 22, 15, 0).getTime();
const HOUR = 3_600_000;

const chat = (id: string, hoursAgo: number, extra: Partial<ISidebarChat> = {}): ISidebarChat => ({
  id,
  title: id,
  status: CHAT_STATUS.none,
  pinned: false,
  projectId: null,
  lastActivityAt: NOW - hoursAgo * HOUR,
  ...extra,
});

describe('dayGroupOf', () => {
  it('splits by the local midnight, not by 24 hours', () => {
    expect(dayGroupOf(NOW - 14 * HOUR, NOW)).toBe(DAY_GROUP.today);
    expect(dayGroupOf(NOW - 16 * HOUR, NOW)).toBe(DAY_GROUP.yesterday);
    expect(dayGroupOf(NOW - 4 * 24 * HOUR, NOW)).toBe(DAY_GROUP.week);
    expect(dayGroupOf(NOW - 9 * 24 * HOUR, NOW)).toBe(DAY_GROUP.older);
  });
});

describe('sectionsOf', () => {
  const projects = [
    { id: 'p1', name: 'harnessly' },
    { id: 'p2', name: 'empty' },
  ];

  it('puts a chat in exactly one section, newest first', () => {
    const chats = [
      chat('old', 30),
      chat('pin', 50, { pinned: true, projectId: 'p1' }),
      chat('proj', 2, { projectId: 'p1' }),
      chat('lost', 1, { projectId: 'gone' }),
      chat('new', 0.5),
    ];
    const { pinned, projects: inProjects, days } = sectionsOf(chats, projects, NOW);
    expect(pinned.map((c) => c.id)).toEqual(['pin']);
    expect(inProjects.map((p) => [p.project.id, p.chats.map((c) => c.id)])).toEqual([
      ['p1', ['proj']],
      ['p2', []],
    ]);
    expect(days.map((d) => [d.group, d.chats.map((c) => c.id)])).toEqual([
      [DAY_GROUP.today, ['new', 'lost']],
      [DAY_GROUP.yesterday, ['old']],
    ]);
  });
});
