// How the stack of the smart notice behaves, one rule set for the chat and the gallery (HRN-1033, the flow spec):
// the front plate changes only by what the person does (paging, a row of the list, answering or putting it away), or,
// while nobody touches the plate, when something more urgent than it comes in; and the pointer on the plate keeps what
// it shows, it never brings back news that has already gone.
import { useState } from 'react';
import type { ISmartItem, TSmartKind } from './smart-notice';

/** The order of the stack: the lower, the more urgent. */
export const KIND_RANK: Record<TSmartKind, number> = {
  code: 0,
  permission: 1,
  machine: 2,
  question: 2,
  plan: 2,
  ask: 2,
  failed: 3,
  limit: 3,
  done: 4,
  info: 4,
};

const EMPTY: ReadonlySet<string> = new Set();

/** What comes forward of the items that just came in: the most urgent of them, if it is more urgent than the front. */
export const arrivalToFront = <T extends ISmartItem>(fresh: readonly T[], front: T | null): T | null => {
  let best: T | null = null;
  for (const item of fresh) if (best === null || KIND_RANK[item.kind] < KIND_RANK[best.kind]) best = item;
  if (best === null) return null;
  if (front !== null && KIND_RANK[best.kind] >= KIND_RANK[front.kind]) return null;
  return best;
};

/**
 * The front plate, kept: once shown it stays the front until the person moves it or it is gone (then the most urgent
 * left). New items go behind it; while nobody touches the plate, one more urgent than the front comes forward.
 * Called while rendering the owner of `mainKey` (it adjusts that state there, as React advises).
 */
export const useFront = <T extends ISmartItem>(
  items: readonly T[],
  mainKey: string | null,
  setMainKey: (key: string | null) => void,
  touched: boolean,
): T | null => {
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set(items.map((item) => item.key)));
  const held = items.find((item) => item.key === mainKey) ?? null;
  const fresh = items.filter((item) => !known.has(item.key));
  if (fresh.length > 0 || known.size !== items.length) {
    setKnown(new Set(items.map((item) => item.key)));
  }
  const forward = touched ? null : arrivalToFront(fresh, held);
  const front = forward ?? held ?? items[0] ?? null;
  const key = front?.key ?? null;
  if (key !== mainKey) setMainKey(key);
  return front;
};

/**
 * The news kept on the plate while it is held (the pointer, the focus, the card open): the news shown when the hold
 * began, never what had already gone. Called while rendering; `shownNews` reads the news on the plate now.
 */
export const useKeptNews = (keep: boolean, shownNews: () => readonly string[]): ReadonlySet<string> => {
  const [kept, setKept] = useState<ReadonlySet<string> | null>(null);
  if (keep && kept === null) {
    const now = new Set(shownNews());
    setKept(now);
    return now;
  }
  if (!keep && kept !== null) {
    setKept(null);
    return EMPTY;
  }
  return kept ?? EMPTY;
};
