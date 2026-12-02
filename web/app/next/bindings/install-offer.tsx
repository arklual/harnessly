// The install sheet in the shell: on a phone's browser tab it comes by itself a few seconds after the app opened
// (unless «Не сейчас» was pressed in the last days), and from the offers in a chat and in Settings → Notifications.
import { useEffect, useSyncExternalStore } from 'react';
import InstallSheet from '@/next/features/install/install-sheet';
import {
  closeInstallSheet,
  installApp,
  useInstallPrompt,
  installPlatform,
  installSnoozed,
  openInstallSheet,
  snoozeInstall,
  useInstallSheet,
} from '@/next/stores/install-offer';

/** How long after the app opened the sheet comes by itself: the person sees the app first. */
const SELF_OPEN_MS = 4000;

const noop = () => () => undefined;

export const InstallOffer = () => {
  const platform = useSyncExternalStore(noop, installPlatform, () => null);
  const open = useInstallSheet();
  const offer = useInstallPrompt();
  useEffect(() => {
    if (platform === null || installSnoozed()) return;
    const id = window.setTimeout(openInstallSheet, SELF_OPEN_MS);
    return () => window.clearTimeout(id);
  }, [platform]);
  if (platform === null) return null;
  return (
    <InstallSheet
      open={open}
      platform={platform}
      onInstall={offer ? installApp : null}
      onLater={() => {
        snoozeInstall();
        closeInstallSheet();
      }}
      onClose={closeInstallSheet}
    />
  );
};
