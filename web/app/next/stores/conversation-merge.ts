// The one rule by which a conversation record enters the list, whoever brings it: a live event of its machine, the
// machine's snapshot, the cluster's copy, or what the browser kept. Every write of `conversationsStore` on the page
// goes through here, so a copy that answers late never lies over what the machine said after it was asked.
//
// A record remembers where it came from. The machine's word is versioned by (epoch, rev): within one epoch the higher
// rev wins, and another epoch (a runtime that started over counts from 1 again) wins whatever the revs. The copy and
// the browser's cache carry no version the machine would recognise, so the machine's word always replaces them; the
// copy replaces the machine's word only when it knows of later activity, and the cache only fills what is missing.

import { batch } from '@/next/core/store';
import { conversationsStore } from '@/next/stores/conversations';
import type { ConvId, Conversation, MachineId } from '@/next/protocol/v2';

export const SOURCE = {
  /** An event of the machine's convs channel. */
  live: 'live',
  /** The machine's own list. */
  snapshot: 'snapshot',
  /** The cluster's copy. */
  central: 'central',
  /** What the browser kept from the last visit. */
  cache: 'cache',
} as const;
export type Source = (typeof SOURCE)[keyof typeof SOURCE];

export interface Origin {
  src: Source;
  /** The runtime's epoch the record's rev counts in; null for a source that is not the machine. */
  epoch: string | null;
  /**
   * The page drew its own look over the record (a chat of a machine that is off, shown stopped). The record is still
   * its source's for the copy, but the machine's next word replaces it at any rev: the look is not the machine's.
   */
  veiled?: true;
}

export const FROM_CENTRAL: Origin = { src: SOURCE.central, epoch: null };
export const FROM_CACHE: Origin = { src: SOURCE.cache, epoch: null };
export const fromLive = (epoch: string | null): Origin => ({ src: SOURCE.live, epoch });
export const fromSnapshot = (epoch: string | null): Origin => ({ src: SOURCE.snapshot, epoch });

// Keyed by the stored object: a record that leaves the store takes its origin with it, nothing to clean up.
const origins = new WeakMap<Conversation, Origin>();

/** Where the record came from. One that entered the store past the rule is trusted no more than the cache. */
export const originOf = (c: Conversation): Origin => origins.get(c) ?? FROM_CACHE;

const isMachine = (o: Origin): boolean => o.src === SOURCE.live || o.src === SOURCE.snapshot;

/** What the rule compares of the word that came: a whole record, or an event that carries only its rev. */
export interface Version {
  rev: number;
  lastActivityAt: number;
}

/** The rule itself: whether a word of `from` at `next` replaces the record held. */
export function supersedes(have: Conversation | undefined, next: Version, from: Origin): boolean {
  if (!have) return true;
  const held = originOf(have);
  if (isMachine(from)) {
    if (!isMachine(held) || held.veiled || held.epoch !== from.epoch) return true;
    return next.rev > have.rev;
  }
  if (from.src === SOURCE.cache) return false;
  if (isMachine(held)) return next.lastActivityAt > have.lastActivityAt;
  // The copy over itself: the answer applied is always the last one asked. Over the cache: unless the cache is newer.
  return held.src === SOURCE.central || next.lastActivityAt >= have.lastActivityAt;
}

function store(c: Conversation, from: Origin): Conversation {
  origins.set(c, from);
  conversationsStore.set(c.id, c);
  return c;
}

/** Brings a whole record. Returns the record the list holds afterwards: this one, or the one that stood. */
export function mergeConversation(next: Conversation, from: Origin): Conversation {
  const have = conversationsStore.get(next.id);
  if (have && !supersedes(have, next, from)) return have;
  return store(next, from);
}

/** Brings an event that changes some fields of a record at a rev; a chat the list does not hold stays absent. */
export function mergeConversationFields(
  id: ConvId,
  rev: number,
  from: Origin,
  fields: (have: Conversation) => Partial<Conversation>,
): void {
  const have = conversationsStore.get(id);
  if (!have || !supersedes(have, { rev, lastActivityAt: have.lastActivityAt }, from)) return;
  store({ ...have, ...fields(have), rev }, from);
}

/**
 * Changes a record by a fact that has no version of its own (one from outside the convs channel). The record keeps
 * its origin; `fn` returns the record itself to change nothing.
 */
export function amendConversation(id: ConvId, fn: (have: Conversation) => Conversation): void {
  const have = conversationsStore.get(id);
  if (!have) return;
  const next = fn(have);
  if (next !== have) store(next, originOf(have));
}

/** Draws the page's own look over a record (see `Origin.veiled`); `look` returns the record itself if it has it. */
export function veilConversation(id: ConvId, look: (have: Conversation) => Conversation): void {
  const have = conversationsStore.get(id);
  if (!have) return;
  const held = originOf(have);
  const next = look(have);
  if (next === have && held.veiled) return;
  store(next, { ...held, veiled: true });
}

export function removeConversation(id: ConvId): void {
  conversationsStore.delete(id);
}

/**
 * The machine's own list, merged in one update of the store: its records come first, and only then the chats of the
 * machine it no longer names go. No reader ever sees the machine's chats gone and not yet back.
 */
export function mergeMachineList(
  machine: MachineId,
  list: readonly Conversation[],
  put: (c: Conversation) => void,
): void {
  batch(() => {
    for (const c of list) put(c);
    const named = new Set(list.map((c) => c.id));
    for (const c of [...conversationsStore.values()]) {
      if (c.machineId === machine && !named.has(c.id)) removeConversation(c.id);
    }
  });
}
