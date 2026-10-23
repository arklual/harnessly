// Which of the page's two interfaces is on screen. The new one (app/next) needs the installation's `next-ui` feature and
// the person's choice; without the feature everyone sees the current interface and no switch is offered.
//
// The choice is read and written here only. It lives in the machine's /api/config for now; when it moves to the
// cluster's database, this hook is the one place that changes.
import { toast } from 'sonner';
import { appConfig } from '@/platform/config';
import useConfigStore, { UI_VERSION, type TUiVersion } from '@/hooks/use-config-store';
import { t } from '@/lib/i18n';

/** The installation offers the new interface. */
export const nextUiInstalled = (): boolean => appConfig().features['next-ui'];

/** Saves the choice; the page swaps its root once it is kept, and says so when it was not. */
const switchTo = (version: TUiVersion): Promise<void> =>
  useConfigStore
    .getState()
    .setUiVersion(version)
    .catch(() => {
      toast.error(t('next.uiSwitch.failed'));
    });

/** The interface to draw now, and the switch to the other one. */
const useUiVersion = (): { shown: TUiVersion; switchTo: (version: TUiVersion) => Promise<void> } => {
  const chosen = useConfigStore((state) => state.uiVersion);
  const shown = nextUiInstalled() && chosen === UI_VERSION.next ? UI_VERSION.next : UI_VERSION.legacy;
  return { shown, switchTo };
};

export default useUiVersion;
