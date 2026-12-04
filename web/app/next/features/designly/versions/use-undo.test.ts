import { describe, expect, it } from 'vitest';
import {
  backTarget,
  chainHolds,
  NO_CHAIN,
  type IUndoChain,
} from '@/next/features/designly/versions/use-undo';
import type { IProjectHistory } from '@/next/features/designly/versions/versions-api';

const history = (ids: string[], unsaved = false): IProjectHistory => ({
  points: ids.map((id, i) => ({ id, at: 1000 - i, who: 'Анна', agent: false, subject: id })),
  named: [],
  unsaved,
});

describe('«Назад» of the editor', () => {
  it('goes to the point before the one on screen', () => {
    expect(backTarget(NO_CHAIN, history(['c', 'b', 'a']))).toEqual({ to: 'b', from: 'c' });
  });

  it('goes to the latest point when the history has not taken the last changes yet', () => {
    expect(backTarget(NO_CHAIN, history(['c', 'b', 'a'], true))).toEqual({ to: 'c', from: null });
  });

  it('has nowhere to go with a single point', () => {
    expect(backTarget(NO_CHAIN, history(['a']))).toBeNull();
  });

  it('steps further back in a row, past the points its own steps made', () => {
    // After «назад» to b the history has the restore's two points on top: «Перед возвратом» and «Вернул».
    const chain: IUndoChain = { last: 'r1', at: 'b', undone: [{ to: 'b', before: 'p1', from: 'c' }] };
    const h = history(['r1', 'p1', 'c', 'b', 'a']);
    expect(chainHolds(chain, h)).toBe(true);
    expect(backTarget(chain, h)).toEqual({ to: 'a', from: 'b' });
  });

  it('starts anew when somebody changed the project since', () => {
    const chain: IUndoChain = { last: 'r1', at: 'b', undone: [{ to: 'b', before: 'p1', from: 'c' }] };
    const h = history(['agent', 'r1', 'p1', 'c', 'b', 'a']);
    expect(chainHolds(chain, h)).toBe(false);
    expect(backTarget(chain, h)).toEqual({ to: 'r1', from: 'agent' });
    expect(chainHolds(chain, history(['r1', 'p1', 'c'], true))).toBe(false);
  });

  it('stops at the oldest point', () => {
    const chain: IUndoChain = { last: 'r1', at: 'a', undone: [{ to: 'a', before: 'p1', from: 'b' }] };
    expect(backTarget(chain, history(['r1', 'p1', 'b', 'a']))).toBeNull();
  });
});
