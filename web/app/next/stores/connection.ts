// The page's view of each machine's socket (spec §2): connecting, live, stale, offline with the moment of the next
// try. The banner «Нет связи · через N с · Сейчас» reads it; «Сейчас» is reconnectNow.

import { createKeyedStore, useKey } from '@/next/core/store';
import type { Connection, MachineId, Ms } from '@/next/protocol/v2';

export const connectionStore = createKeyedStore<MachineId, Connection>();

export const useConnection = (m: MachineId | null): Connection | undefined => useKey(connectionStore, m);

/** Whole seconds until the next try, by the page's clock; null when no try is planned (unauthorized). */
export function secondsToRetry(c: Connection, now: Ms): number | null {
  if (c.k !== 'offline' || !Number.isFinite(c.retryAt)) return null;
  return Math.max(0, Math.ceil((c.retryAt - now) / 1000));
}

type Reconnect = (m: MachineId) => void;
let reconnect: Reconnect = () => {};

/** The realtime layer registers how «Сейчас» reconnects a machine. */
export function onReconnectNow(fn: Reconnect): void {
  reconnect = fn;
}

export const reconnectNow = (m: MachineId): void => reconnect(m);
