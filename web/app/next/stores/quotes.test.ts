import { describe, expect, it } from 'vitest';
import { quoteLabel, withQuotes } from '@/next/stores/quotes';

describe('quotes', () => {
  it('lead the message as Markdown quotes, a remark under its quote', () => {
    const text = withQuotes(
      [
        { id: 'q1', text: 'first line\nsecond line', note: null },
        { id: 'q2', text: 'this part', note: 'is wrong' },
      ],
      'fix both',
    );
    expect(text).toBe('> first line\n> second line\n\n> this part\n\nis wrong\n\nfix both');
  });

  it('send a bare quote without an empty tail', () => {
    expect(withQuotes([{ id: 'q', text: 'only', note: null }], '')).toBe('> only');
    expect(withQuotes([], 'plain')).toBe('plain');
  });

  it('name a chip by the quote, shortened, and the remark after a dash', () => {
    expect(quoteLabel({ id: 'q', text: 'short', note: null })).toBe('«short»');
    const long = quoteLabel({ id: 'q', text: 'x'.repeat(80), note: 'y'.repeat(60) });
    expect(long.startsWith(`«${'x'.repeat(33)}…» — `)).toBe(true);
    expect(long.endsWith('…')).toBe(true);
  });
});
