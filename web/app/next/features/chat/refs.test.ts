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
      { ref: 'mr', label: '!87' },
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
      { ref: 'mr', label: '!9' },
      { text: ' and ' },
      { ref: 'task', label: 'OPS-244' },
    ]);
  });
});
