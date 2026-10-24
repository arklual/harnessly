import { describe, expect, it } from 'vitest';
import { splitPasted } from '@/next/features/chat/user-message';

describe('splitPasted', () => {
  it('keeps a plain message whole', () => {
    expect(splitPasted('hello')).toEqual([{ key: 't0', text: 'hello', pasted: false }]);
  });

  it('takes the pasted block out of its tags, with the typed text around it', () => {
    const text = 'look\n<pasted_content id="39fe">\nline one\nline two\n</pasted_content id="39fe">\nfix it';
    expect(splitPasted(text).map(({ text: t, pasted }) => [t, pasted])).toEqual([
      ['look', false],
      ['line one\nline two', true],
      ['fix it', false],
    ]);
  });
});
