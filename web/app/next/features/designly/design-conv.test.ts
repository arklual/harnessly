import { describe, expect, it } from 'vitest';
import {
  DESIGN_CONV,
  inFolder,
  pickDesignConv,
  type IDesignConvRow,
} from '@/next/features/designly/design-conv';

const DIR = '/lib/abc';
const row = (id: string, lastActivityAt: number, cwd = DIR): IDesignConvRow => ({ id, cwd, lastActivityAt });

describe('inFolder', () => {
  it('takes the folder and what is under it, not a sibling with the same start', () => {
    expect(inFolder('/lib/abc', DIR)).toBe(true);
    expect(inFolder('/lib/abc/', DIR)).toBe(true);
    expect(inFolder('/lib/abc/pages', DIR)).toBe(true);
    expect(inFolder('/lib/abc2', DIR)).toBe(false);
  });
});

describe('pickDesignConv', () => {
  it('knows nothing without a binding and a list', () => {
    expect(pickDesignConv({ bound: null, list: null, answered: false, dir: DIR })).toEqual({
      k: DESIGN_CONV.unknown,
    });
    expect(pickDesignConv({ bound: null, list: [], answered: true, dir: null })).toEqual({
      k: DESIGN_CONV.unknown,
    });
  });

  it('shows the bound chat at once, before any list', () => {
    const bound = { id: 'tab-a', fresh: false };
    expect(pickDesignConv({ bound, list: null, answered: false, dir: null })).toEqual({
      k: DESIGN_CONV.conv,
      id: 'tab-a',
      adopt: false,
    });
  });

  it("adopts the folder's latest chat when nothing is bound", () => {
    const list = [row('tab-old', 10), row('tab-other', 99, '/elsewhere'), row('tab-new', 20, `${DIR}/x`)];
    expect(pickDesignConv({ bound: null, list, answered: true, dir: DIR })).toEqual({
      k: DESIGN_CONV.conv,
      id: 'tab-new',
      adopt: true,
    });
  });

  it('keeps the bound chat when another chat of the folder moves (a re-read list)', () => {
    const bound = { id: 'tab-a', fresh: false };
    const before = [row('tab-a', 30), row('tab-b', 10)];
    const after = [row('tab-b', 50), row('tab-a', 30)];
    for (const list of [before, after])
      expect(pickDesignConv({ bound, list, answered: true, dir: DIR })).toEqual({
        k: DESIGN_CONV.conv,
        id: 'tab-a',
        adopt: false,
      });
  });

  it('keeps a chat it just made though the list has not caught up', () => {
    const bound = { id: 'tab-made', fresh: true };
    expect(pickDesignConv({ bound, list: [row('tab-b', 50)], answered: true, dir: DIR })).toMatchObject({
      id: 'tab-made',
    });
  });

  it('lets go of a chat only the machine itself says is gone', () => {
    const bound = { id: 'tab-gone', fresh: false };
    const list = [row('tab-b', 50)];
    expect(pickDesignConv({ bound, list, answered: false, dir: DIR })).toMatchObject({ id: 'tab-gone' });
    expect(pickDesignConv({ bound, list, answered: true, dir: DIR })).toEqual({
      k: DESIGN_CONV.conv,
      id: 'tab-b',
      adopt: true,
    });
  });

  it("has no chat only by the machine's word: a cached list without one waits", () => {
    const list = [row('tab-x', 5, '/elsewhere')];
    expect(pickDesignConv({ bound: null, list, answered: false, dir: DIR })).toEqual({
      k: DESIGN_CONV.unknown,
    });
    expect(pickDesignConv({ bound: null, list, answered: true, dir: DIR })).toEqual({ k: DESIGN_CONV.none });
  });

  it("takes no other chat of the folder while the first message makes the design's own", () => {
    const list = [row('tab-someone', 50)];
    expect(pickDesignConv({ bound: null, list, answered: true, dir: DIR, making: true })).toEqual({
      k: DESIGN_CONV.none,
    });
  });
});
