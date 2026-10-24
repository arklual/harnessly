import { beforeAll, describe, expect, it } from 'vitest';
import { pinLocale } from '@/next/i18n';
import { agoText, barText, mentionOf, rowMeta, rowTag } from '@/next/features/apps/model';
import type { AppRow } from '@/next/protocol/v2';

beforeAll(() => pinLocale('en'));

const DAY = 86_400_000;
const NOW = new Date(2026, 9, 24, 15, 0, 0).getTime();

const row = (patch: Partial<AppRow>): AppRow => ({
  key: 'k',
  id: 'TCK-1',
  title: 'A title',
  url: 'https://tracker.example.com/issue/TCK-1',
  state: null,
  flag: null,
  tone: null,
  project: null,
  person: null,
  target: null,
  updatedAt: NOW,
  progress: null,
  ...patch,
});

describe('apps model', () => {
  it('words an epic by its tasks, and an epic without tasks says so', () => {
    expect(rowMeta('tracker', 'epics', row({ progress: { done: 7, total: 12 } }), NOW)).toBe(
      '7 of 12 tasks done',
    );
    expect(rowMeta('tracker', 'epics', row({ progress: { done: 1, total: 1 } }), NOW)).toBe(
      '1 of 1 task done',
    );
    expect(rowMeta('tracker', 'epics', row({ progress: { done: 0, total: 0 } }), NOW)).toBe(
      'The epic has no tasks yet',
    );
  });

  it('words a task that stands still by its person and days, leaving out a person it does not know', () => {
    const stuck = row({ person: 'Bob', updatedAt: NOW - 9 * DAY });
    expect(rowMeta('tracker', 'stale', stuck, NOW)).toBe('Bob · 9 days without a move');
    expect(rowMeta('tracker', 'stale', { ...stuck, person: null }, NOW)).toBe('9 days without a move');
  });

  it('words a merge request waiting for review by project, author and time', () => {
    const waiting = row({ project: 'api', person: 'Bob', updatedAt: NOW - 2 * 3_600_000, flag: 'review' });
    expect(rowMeta('gitlab', 'review', waiting, NOW)).toBe('api · Bob · 2 hours ago');
  });

  it('words a merge request that stands still by what it is stuck on', () => {
    const base = row({ project: 'clientka', updatedAt: NOW - 6 * DAY, target: 'main' });
    expect(rowMeta('gitlab', 'stale', { ...base, flag: 'conflict' }, NOW)).toBe(
      'clientka · 6 days · conflicts with main',
    );
    expect(rowMeta('gitlab', 'stale', { ...base, flag: 'conflict', target: null }, NOW)).toBe(
      'clientka · 6 days · has conflicts',
    );
    expect(rowMeta('gitlab', 'stale', { ...base, flag: 'ci-failed' }, NOW)).toBe(
      'clientka · 6 days · pipeline failed',
    );
    expect(rowMeta('gitlab', 'stale', { ...base, flag: 'no-reviewer' }, NOW)).toBe(
      'clientka · 6 days · no reviewer',
    );
    expect(rowMeta('gitlab', 'stale', { ...base, flag: 'open' }, NOW)).toBe('clientka · 6 days');
  });

  it('says «when» in minutes, hours, yesterday and days', () => {
    expect(agoText(NOW - 20_000, NOW)).toBe('just now');
    expect(agoText(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(agoText(NOW - 3_600_000, NOW)).toBe('1 hour ago');
    expect(agoText(new Date(2026, 9, 23, 9, 0).getTime(), NOW)).toBe('yesterday');
    expect(agoText(new Date(2026, 9, 21, 9, 0).getTime(), NOW)).toBe('3 days ago');
  });

  it('tags a task by the tracker’s state, in words it has for the usual ones, and a merge request by its flag', () => {
    expect(rowTag(row({ state: 'In Progress' }))).toBe('In progress');
    expect(rowTag(row({ state: 'Ожидает ответа' }))).toBe('Ожидает ответа');
    expect(rowTag(row({ flag: 'ci-failed' }))).toBe('CI failed');
    expect(rowTag(row({ flag: 'no-reviewer' }))).toBe('Open');
    expect(rowTag(row({}))).toBeNull();
  });

  it('names the bar by the row’s id for one, by the count for several', () => {
    expect(barText('tracker', [row({ id: 'TCK-9' })])).toBe('TCK-9');
    expect(barText('tracker', [row({}), row({})])).toBe('2 tasks');
    expect(barText('gitlab', [row({}), row({}), row({})])).toBe('3 MR');
  });

  it('turns a row into the chip of a new chat, a merge request by its link', () => {
    const task = row({ key: 'TCK-1', id: 'TCK-1', title: 'An epic' });
    expect(mentionOf('tracker', task)).toEqual({
      id: 'TCK-1',
      kind: 'task',
      label: 'TCK-1 · An epic',
      url: 'https://tracker.example.com/issue/TCK-1',
    });
    const mr = row({
      key: 'https://g/x/-/merge_requests/5',
      id: '!5',
      title: 'Fix',
      url: 'https://g/x/-/merge_requests/5',
    });
    expect(mentionOf('gitlab', mr)).toMatchObject({ id: mr.key, kind: 'mr', label: '!5 · Fix' });
  });
});
