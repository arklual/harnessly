// The conversations of every machine, from the convs channel: one record per conversation, replaced by rev. Unread
// is lastTurn.endedAt > seenAt; it is never an agent state.

import { createKeyedStore, sameItems, useAll, useKey } from '@/next/core/store';
import type { ConvId, Conversation, MachineId } from '@/next/protocol/v2';

export const conversationsStore = createKeyedStore<ConvId, Conversation>();
/** Whether a machine's convs snapshot has arrived: absent means loading, not empty. */
export const convsLoadedStore = createKeyedStore<MachineId, true>();

export const useConversation = (id: ConvId | null) => useKey(conversationsStore, id);

export const isUnread = (c: Conversation): boolean =>
  c.lastTurn !== null && c.lastTurn.endedAt !== null && c.lastTurn.endedAt > c.seenAt;

/** Pinned first, then by last activity. */
export const byActivity = (a: Conversation, b: Conversation): number =>
  Number(b.pinned) - Number(a.pinned) || b.lastActivityAt - a.lastActivityAt;

/** A machine's conversations (or every machine's with null), sorted; null until its snapshot arrived. */
export function useConversationList(machine: MachineId | null): Conversation[] | null {
  const loaded = useAll(convsLoadedStore, (s) => (machine === null ? s.size > 0 : s.has(machine)));
  const list = useAll(
    conversationsStore,
    (s) => [...s.values()].filter((c) => machine === null || c.machineId === machine).sort(byActivity),
    sameItems,
  );
  return loaded ? list : null;
}
