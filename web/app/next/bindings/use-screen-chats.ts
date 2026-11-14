// The screens' own chats of the machines on the list (HRN-1362): read once a machine, so the sidebar can leave them out.
import { useEffect } from 'react';
import { loadSettingsChats } from '@/next/features/settings/changes-api';
import { isRefused } from '@/next/features/settings/platform-answer';
import type { MachineId } from '@/next/protocol/v2';
import { noteScreenChats, screenChatsKnown, useScreenChats } from '@/next/stores/screen-chats';

const asked = new Set<MachineId>();

export const useScreenChatsOf = (machines: readonly MachineId[]): ReadonlySet<string> => {
  const key = machines.join(' ');
  useEffect(() => {
    for (const machine of key ? (key.split(' ') as MachineId[]) : []) {
      if (asked.has(machine) || screenChatsKnown(machine)) continue;
      asked.add(machine);
      void loadSettingsChats(machine).then((res) => {
        if ('ok' in res && !isRefused(res.value)) noteScreenChats(machine, res.value);
        else asked.delete(machine);
      });
    }
  }, [key]);
  return useScreenChats();
};
