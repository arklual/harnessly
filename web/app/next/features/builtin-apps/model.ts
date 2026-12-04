// «Доски» and «Документы»: the two apps every organization has from the hub (docs/hub/environment.md, «Built-in
// apps»). A person has one when their machine's environment installed it; the organization turning it off, or a hub
// without the service, leaves it out of the machine's list, and then nothing here names it. The person's own switch is
// the environment app's (turned off for themselves), unless the organization pinned it.
import type { IInstalledApp } from '@/next/features/app-views/api';

export const BUILTIN_APPS = [
  { id: 'harnessly.boards', key: 'boards', icon: 'shapes' },
  { id: 'harnessly.docs', key: 'docs', icon: 'file-text' },
] as const;

export type TBuiltInKey = (typeof BUILTIN_APPS)[number]['key'];

export interface IBuiltInApp {
  id: string;
  key: TBuiltInKey;
  icon: string;
  /** The person has it on; false: they took it off for themselves. */
  on: boolean;
  /** The organization pinned it: there is no switch. */
  locked: boolean;
}

/** The built-in apps the person can have, in the order they are named everywhere. */
export const builtInApps = (installed: readonly IInstalledApp[] | null): IBuiltInApp[] =>
  BUILTIN_APPS.flatMap((app) => {
    const found = installed?.find((item) => item.id === app.id && item.env === true);
    return found ? [{ ...app, on: found.muted !== true, locked: found.locked === true }] : [];
  });

const SEEN_KEY = 'hx:builtin-apps-intro';

/** «Появились доски и документы» was shown to this person in this browser. */
export const introSeen = (): boolean => {
  try {
    return window.localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    // Storage blocked: the window would come on every page, so it does not come at all.
    return true;
  }
};

export const markIntroSeen = () => {
  try {
    window.localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Storage that throws: the window goes for this page.
  }
};
