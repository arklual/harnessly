import { describe, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({ taskKeyPattern: '[A-Z][A-Z0-9]{1,9}-\\d{1,6}' }));
vi.mock('@/platform/config', () => ({ appConfig: () => config }));

import { splitRefs } from '@/next/features/chat/refs';

describe('splitRefs', () => {
  it('finds tasks and paths in place; a bare merge request number stays a word', () => {
    expect(splitRefs('Fixed TCK-3142 in !87, see web/app/next/feed.tsx:12.')).toEqual([
      { text: 'Fixed ' },
      { ref: 'task', label: 'TCK-3142' },
      { text: ' in !87, see ' },
      { ref: 'file', label: 'web/app/next/feed.tsx:12' },
      { text: '.' },
    ]);
  });

  it('leaves plain words with dots, exclamations and lone file names as text', () => {
    expect(splitRefs('Done! Version 1.2 of feed.tsx, e.g. this.')).toEqual([
      { text: 'Done! Version 1.2 of feed.tsx, e.g. this.' },
    ]);
  });

  it("finds tasks when the tracker's key pattern has groups of its own", () => {
    config.taskKeyPattern = '(TCK|EXP|OPS)-[0-9]{1,6}';
    expect(splitRefs('admin-beeff !9 and OPS-244')).toEqual([
      { text: 'admin-beeff !9 and ' },
      { ref: 'task', label: 'OPS-244' },
    ]);
  });
});
