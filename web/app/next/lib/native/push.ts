// Push of the iOS app (HRN-1903): the shell gives the device's token of Apple's push service, the page registers it on the
// same route as a browser's subscription, and a tap on a notification comes back as push.open with the chat to open.
// The machine sends the notification through its hub, which holds the developer account's key.
import type { INativeShell } from './native';

export interface INativePushDeps {
  /** Saves the token: POST /api/push/subscribe { apns, deviceId, machine }. */
  save(apns: { env: 'production' | 'sandbox'; token: string }): Promise<boolean>;
  /** Opens the conversation of a tab (on its machine when the notification named one). */
  open(tabId: string, machineId?: string): void;
}

/**
 * Connects the iOS shell's push to the page; the returned function stops following taps. A shell without push.token
 * (the desktop one) is left alone: there the browser's Web Push or the shell's own notifications work.
 */
export const connectNativePush = (native: INativeShell | undefined, deps: INativePushDeps): (() => void) => {
  if (!native) return () => {};
  const stop = native.has('push.open')
    ? native.on('push.open', (p) => {
        if (p && typeof p.tabId === 'string' && p.tabId) deps.open(p.tabId, p.machine || undefined);
      })
    : () => {};
  if (native.has('push.token')) {
    void native
      .call('push.token')
      .then((apns) => (apns && apns.token ? deps.save(apns) : false))
      .catch(() => false);
  }
  return stop;
};
