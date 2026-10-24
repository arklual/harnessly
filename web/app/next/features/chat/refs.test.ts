import { describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({ taskKeyPattern: '[A-Z][A-Z0-9]{1,9}-\\d{1,6}' }));
vi.mock('@/platform/config', () => ({ appConfig: () => config }));

import { splitRefs } from '@/next/features/chat/refs';

describe('splitRefs', () => {
  it('finds tasks, merge requests and paths in place', () => {
    expect(splitRefs('Fixed TCK-3142 in !87, see web/app/next/feed.tsx:12.')).toEqual([
      { text: 'Fixed ' },
      { ref: 'task', label: 'TCK-3142' },
      { text: ' in ' },
      { ref: 'mr', label: '!87', hint: 'in' },
      { text: ', see ' },
      { ref: 'file', label: 'web/app/next/feed.tsx:12' },
      { text: '.' },
    ]);
  });

  it('leaves plain words with dots, exclamations and lone file names as text', () => {
    expect(splitRefs('Done! Version 1.2 of feed.tsx, e.g. this.')).toEqual([
      { text: 'Done! Version 1.2 of feed.tsx, e.g. this.' },
    ]);
  });

  it("tells a merge request from a file when the tracker's key pattern has groups of its own", () => {
    config.taskKeyPattern = '(TCK|EXP|OPS)-[0-9]{1,6}';
    expect(splitRefs('admin-beeff !9 and OPS-244')).toEqual([
      { text: 'admin-beeff ' },
      { ref: 'mr', label: '!9', hint: 'admin-beeff' },
      { text: ' and ' },
      { ref: 'task', label: 'OPS-244' },
    ]);
  });

  it('takes the project written before a merge request as its hint', () => {
    expect(splitRefs('harnessly !80, llm-platform !104 and (group/sub/proj !7).')).toEqual([
      { text: 'harnessly ' },
      { ref: 'mr', label: '!80', hint: 'harnessly' },
      { text: ', llm-platform ' },
      { ref: 'mr', label: '!104', hint: 'llm-platform' },
      { text: ' and (group/sub/proj ' },
      { ref: 'mr', label: '!7', hint: 'group/sub/proj' },
      { text: ').' },
    ]);
  });

  it('has no hint where no word stands right before the number', () => {
    const hints = (text: string) =>
      splitRefs(text).flatMap((s) => ('ref' in s && s.ref === 'mr' ? [s.hint ?? null] : []));
    expect(hints('!5 first')).toEqual([null]);
    expect(hints('merge  !5 two spaces')).toEqual([null]);
    expect(hints('line\n!5 after a break')).toEqual([null]);
    expect(hints('в !5 по-русски')).toEqual([null]);
    expect(hints('/etc !5 is a path')).toEqual([null]);
    expect(hints('Fixed in !87.')).toEqual(['in']);
    expect(hints('harnessly. !5')).toEqual([null]);
  });

  it('takes the hint from the code or the emphasis the text follows', () => {
    expect(splitRefs(' !80 is merged', 'harnessly')).toEqual([
      { text: ' ' },
      { ref: 'mr', label: '!80', hint: 'harnessly' },
      { text: ' is merged' },
    ]);
    expect(splitRefs(' !80', 'not a name')).toEqual([{ text: ' ' }, { ref: 'mr', label: '!80' }]);
    expect(splitRefs('x !80', 'harnessly')).toEqual([{ text: 'x ' }, { ref: 'mr', label: '!80', hint: 'x' }]);
  });
});
