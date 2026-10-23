import { describe, expect, it, vi } from 'vitest';

vi.mock('@/platform/config', () => ({
  appConfig: () => ({ taskKeyPattern: '[A-Z][A-Z0-9]{1,9}-\\d{1,6}' }),
}));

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
});
