// Where the merge requests the text names open (GET .../open-refs), asked ahead of the click: a `!80` that opens
// nothing is drawn as plain text, never as a chip that answers «nothing to open». The chips of a message that
// appear in one moment are asked in one request; an answer is kept, so a message that scrolls back is not asked again.

import { useEffect } from 'react';
import { loadOpenRefs } from '@/next/commands/pages';
import { createKeyedStore, flush, useKey } from '@/next/core/store';
import type { ConvId, MachineId, Ms, OpenTarget } from '@/next/protocol/v2';

export interface IRefScope {
  machine: MachineId;
  conv: ConvId;
}

export interface IOpenedRef {
  /** Where it opens; null: nowhere, the text is not a merge request of this chat. */
  open: OpenTarget | null;
  at: Ms;
}

/** The refs of one request are the chips that appeared within this long. */
export const GATHER_MS = 60;
/** An answer that opens is good this long; the one that does not is asked again sooner (the merge request may be made
 *  a minute later), and a request that failed is not repeated at once. */
export const FOUND_FRESH_MS = 10 * 60_000;
export const MISSING_FRESH_MS = 60_000;
export const FAILED_RETRY_MS = 15_000;
/** The runtime answers at most this many refs at once. */
export const REFS_PER_REQUEST = 32;
const KEPT = 1000;

const SEP = '\u0000';

export const openedRefs = createKeyedStore<string, IOpenedRef>();

const keyOf = (scope: IRefScope, ref: string): string => [scope.machine, scope.conv, ref].join(SEP);

const queued = new Map<string, { scope: IRefScope; refs: Set<string> }>();
const asking = new Set<string>();
const failedAt = new Map<string, Ms>();
let timer: ReturnType<typeof setTimeout> | null = null;

const isFresh = (answer: IOpenedRef, now: Ms): boolean =>
  now - answer.at < (answer.open ? FOUND_FRESH_MS : MISSING_FRESH_MS);

function remember(scope: IRefScope, answers: readonly { ref: string; open: OpenTarget | null }[]): void {
  const at = Date.now();
  for (const { ref, open } of answers) openedRefs.set(keyOf(scope, ref), { open, at });
  if (openedRefs.size > KEPT) {
    const drop = [...openedRefs.keys()].slice(0, KEPT / 2);
    for (const key of drop) openedRefs.delete(key);
  }
  flush();
}

async function send(scope: IRefScope, refs: string[]): Promise<void> {
  const res = await loadOpenRefs(scope.machine, scope.conv, refs);
  const now = Date.now();
  if ('ok' in res) remember(scope, res.value.refs);
  else for (const ref of refs) failedAt.set(keyOf(scope, ref), now);
  for (const ref of refs) asking.delete(keyOf(scope, ref));
}

function gathered(): void {
  timer = null;
  const groups = [...queued.values()];
  queued.clear();
  for (const { scope, refs } of groups) {
    const all = [...refs];
    for (let i = 0; i < all.length; i += REFS_PER_REQUEST)
      void send(scope, all.slice(i, i + REFS_PER_REQUEST));
  }
}

/** Asks where a ref opens unless that is known and fresh, or being asked. */
export function askOpenedRef(scope: IRefScope, ref: string): void {
  const key = keyOf(scope, ref);
  const now = Date.now();
  const known = openedRefs.get(key);
  const failed = failedAt.get(key);
  if (
    asking.has(key) ||
    (known && isFresh(known, now)) ||
    (failed !== undefined && now - failed < FAILED_RETRY_MS)
  )
    return;
  asking.add(key);
  const group = queued.get(`${scope.machine}${SEP}${scope.conv}`) ?? { scope, refs: new Set<string>() };
  group.refs.add(ref);
  queued.set(`${scope.machine}${SEP}${scope.conv}`, group);
  timer ??= setTimeout(gathered, GATHER_MS);
}

/** What the runtime said of a ref; undefined until it did. */
export function useOpenedRef(scope: IRefScope | null, ref: string | null): IOpenedRef | undefined {
  const key = scope && ref ? keyOf(scope, ref) : null;
  const answer = useKey(openedRefs, key);
  useEffect(() => {
    if (scope && ref) askOpenedRef(scope, ref);
  }, [scope, ref]);
  return answer;
}

/** Tests: forget everything. */
export function resetOpenedRefs(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  queued.clear();
  asking.clear();
  failedAt.clear();
  for (const key of [...openedRefs.keys()]) openedRefs.delete(key);
}
