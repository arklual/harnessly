import { describe, expect, it } from 'vitest';
import { excerptOf } from '@/next/features/subagents/excerpt';

describe('the excerpt of what a subagent returned', () => {
  it('is the first three lines without the empty ones, and says when there is more', () => {
    const out = excerptOf('one\n\ntwo\n\nthree\nfour');
    expect(out).toEqual({ text: 'one\ntwo\nthree', more: true });
  });

  it('is all of a short answer', () => {
    expect(excerptOf('done')).toEqual({ text: 'done', more: false });
  });

  it('closes a code block it cut open', () => {
    const out = excerptOf('Result:\n```ts\nconst a = 1;\nconst b = 2;');
    expect(out.text.endsWith('\n```')).toBe(true);
    expect(out.more).toBe(true);
  });
});
