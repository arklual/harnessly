// The chats a screen's own agent runs in (Settings: HRN-1362). They are the screen's, answered in its field, not the
// person's: the sidebar leaves them out. Whoever reads a machine's list of them notes it here.
import { useSyncExternalStore } from 'react';
import type { MachineId } from '@/next/protocol/v2';

/** By machine: the ids of its screens' chats. Absent: not read yet. */
const byMachine = new Map<MachineId, ReadonlySet<string>>();
let all: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

const tell = () => {
  all = new Set([...byMachine.values()].flatMap((ids) => [...ids]));
  for (const fn of listeners) fn();
};

export const noteScreenChats = (machine: MachineId, ids: readonly string[]) => {
  const had = byMachine.get(machine);
  if (had && had.size === ids.length && ids.every((id) => had.has(id))) return;
  byMachine.set(machine, new Set(ids));
  tell();
};

export const addScreenChat = (machine: MachineId, id: string) => {
  const had = byMachine.get(machine) ?? new Set<string>();
  if (had.has(id)) return;
  byMachine.set(machine, new Set([...had, id]));
  tell();
};

/** Has the machine's list been read. */
export const screenChatsKnown = (machine: MachineId) => byMachine.has(machine);

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** Every machine's screens' chats known so far. */
export const useScreenChats = (): ReadonlySet<string> => useSyncExternalStore(subscribe, () => all);
