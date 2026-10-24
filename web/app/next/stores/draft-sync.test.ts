import { describe, expect, it } from 'vitest';
import { isPristine, judgeRemote, nextWrite, REMOTE } from '@/next/stores/draft-sync';

const base = (rev: number, text: string) => ({ rev, text });

describe('the rules between a field and a draft of another device', () => {
  it('a field is pristine while its text is the one of its base; a field never synced, while it is empty', () => {
    expect(isPristine('привет', base(3, 'привет'))).toBe(true);
    expect(isPristine('привет!', base(3, 'привет'))).toBe(false);
    expect(isPristine('', undefined)).toBe(true);
    expect(isPristine('что-то своё', undefined)).toBe(false);
  });

  it('an older or the same revision changes nothing', () => {
    expect(judgeRemote('a', base(4, 'a'), { rev: 4, text: 'b' }, false)).toBe(REMOTE.ignore);
    expect(judgeRemote('a', base(4, 'a'), { rev: 2, text: '' }, false)).toBe(REMOTE.ignore);
  });

  it('a pristine field takes the newer text, a clear included', () => {
    expect(judgeRemote('Проверь', base(3, 'Проверь'), { rev: 4, text: '' }, false)).toBe(REMOTE.take);
    expect(judgeRemote('', undefined, { rev: 7, text: 'с телефона' }, false)).toBe(REMOTE.take);
  });

  it('a field changed here keeps its text; so does one whose write is on its way', () => {
    expect(judgeRemote('Проверь миграцию', base(3, 'Проверь'), { rev: 4, text: '' }, false)).toBe(REMOTE.keep);
    expect(judgeRemote('Проверь', base(3, 'Проверь'), { rev: 4, text: 'x' }, true)).toBe(REMOTE.keep);
    expect(judgeRemote('своё', undefined, { rev: 1, text: 'чужое' }, false)).toBe(REMOTE.keep);
  });

  it('the next write is the next revision of the base, and none while the machine has the text', () => {
    expect(nextWrite('abc', base(3, 'ab'))).toEqual({ text: 'abc', rev: 4 });
    expect(nextWrite('', base(3, 'ab'))).toEqual({ text: '', rev: 4 });
    expect(nextWrite('первое', undefined)).toEqual({ text: 'первое', rev: 1 });
    expect(nextWrite('ab', base(3, 'ab'))).toBeNull();
    expect(nextWrite('', undefined)).toBeNull();
  });
});
