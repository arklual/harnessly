// «Доски» and «Документы» of the open machine: which of them the person has, and their one switch (the environment
// app's «для себя»). After a switch the machine's apps are read again, so the sidebar and every screen follow.
import { useCallback, useMemo } from 'react';
import { muteTeamApp } from '@/next/features/app-catalog/api';
import { refreshInstalledApps, useInstalledApps } from '@/next/features/app-views/api';
import { builtInApps, type IBuiltInApp } from '@/next/features/builtin-apps/model';
import type { MachineId } from '@/next/protocol/v2';

export interface IBuiltInAppsHandle {
  apps: IBuiltInApp[];
  onSwitch: (app: IBuiltInApp, on: boolean) => Promise<void>;
}

export const useBuiltInApps = (machine: MachineId | null): IBuiltInAppsHandle => {
  const installed = useInstalledApps(machine ?? 'local', 0, machine !== null).list;
  const apps = useMemo(() => builtInApps(installed?.apps ?? null), [installed]);
  const onSwitch = useCallback(
    async (app: IBuiltInApp, on: boolean) => {
      if (machine === null) return;
      await muteTeamApp(machine, app.id, !on);
      refreshInstalledApps(machine);
    },
    [machine],
  );
  return { apps, onSwitch };
};
