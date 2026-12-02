// The app installed on a phone (a PWA on the Home Screen) is what gets notifications there: an iPhone's Safari tab
// cannot subscribe to web push at all, and the person wants the same on Android. On a phone in a browser tab the
// offer is to install, not to allow notifications; once installed, the app asks for them itself.
import { createStore, useStore } from '@/next/core/store';

/** How the device runs the app now. */
export const INSTALL_PLATFORM = { ios: 'ios', android: 'android' } as const;
export type TInstallPlatform = (typeof INSTALL_PLATFORM)[keyof typeof INSTALL_PLATFORM];

export const standalone = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** The phone whose browser tab this is, null on a computer or inside the installed app. */
export const installPlatform = (): TInstallPlatform | null => {
  if (typeof navigator === 'undefined' || standalone()) return null;
  const ua = navigator.userAgent;
  if (
    /iPhone|iPod/.test(ua) ||
    /iPad/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
    return INSTALL_PLATFORM.ios;
  if (/Android/i.test(ua)) return INSTALL_PLATFORM.android;
  return null;
};

/** The sheet is open (by itself once, or from an offer in a chat or Settings). */
export const installSheetStore = createStore<boolean>(false);
export const useInstallSheet = (): boolean => useStore(installSheetStore);
export const openInstallSheet = (): void => installSheetStore.set(true);
export const closeInstallSheet = (): void => installSheetStore.set(false);

const SNOOZE_KEY = 'hx-install-snooze';
/** «Не сейчас» keeps the sheet from coming by itself for this long. */
export const INSTALL_SNOOZE_MS = 5 * 24 * 60 * 60 * 1000;

export const installSnoozed = (now = Date.now()): boolean => {
  try {
    const at = Number(window.localStorage.getItem(SNOOZE_KEY));
    return Number.isFinite(at) && at > 0 && now - at < INSTALL_SNOOZE_MS;
  } catch {
    return false;
  }
};

export const snoozeInstall = (now = Date.now()): void => {
  try {
    window.localStorage.setItem(SNOOZE_KEY, String(now));
  } catch {
    // Nothing kept: it may come again next visit.
  }
};

/** The install offer Chromium browsers make once the page qualifies (`beforeinstallprompt`); Safari has none. */
interface IInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const installPromptStore = createStore<IInstallPromptEvent | null>(null);
export const useInstallPrompt = () => useStore(installPromptStore);

/** The browser fires `beforeinstallprompt` once, early: the event is kept until the person asks for it. */
export const captureInstallPrompt = (): (() => void) => {
  const keep = (event: Event) => {
    event.preventDefault();
    installPromptStore.set(event as IInstallPromptEvent);
  };
  const forget = () => {
    installPromptStore.set(null);
    installSheetStore.set(false);
  };
  window.addEventListener('beforeinstallprompt', keep);
  window.addEventListener('appinstalled', forget);
  return () => {
    window.removeEventListener('beforeinstallprompt', keep);
    window.removeEventListener('appinstalled', forget);
  };
};

/** Android's own install dialog; true when the person installed. */
export const installApp = async (): Promise<boolean> => {
  const offer = installPromptStore.get();
  if (!offer) return false;
  await offer.prompt();
  const { outcome } = await offer.userChoice;
  installPromptStore.set(null);
  return outcome === 'accepted';
};
