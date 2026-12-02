// Notifications ask once per device on its first visit (the person's call: news must reach every device, the phone
// too, without hunting for a switch). A browser lets a page ask only from a gesture (iOS above all), so the first press
// or key in the app asks and subscribes this device to the machine's web push, the same way Settings → Notifications
// does. Asked once: an answer, or a browser that cannot subscribe here, is not asked again; the switch in Settings and
// the offer in a chat remain.
import { useEffect } from 'react';
import { SYSTEM_PERMISSION, systemPermission } from '@/next/features/notifications/ping';
import { onPushOfferState, pushOfferState, requestPushEnable } from '@/next/stores/push-offer';
import { setNotify } from '@/next/stores/notices';

const ASKED_KEY = 'hx-push-first-visit';

const asked = (): boolean => {
  try {
    return window.localStorage.getItem(ASKED_KEY) !== null;
  } catch {
    return true;
  }
};

const markAsked = () => {
  try {
    window.localStorage.setItem(ASKED_KEY, String(Date.now()));
  } catch {
    // A browser that keeps nothing asks again next visit: harmless.
  }
};

export const usePushFirstVisit = () => {
  useEffect(() => {
    if (asked() || typeof window === 'undefined') return;
    let armed = false;
    const ask = () => {
      disarm();
      const permission = systemPermission();
      if (asked() || pushOfferState() !== 'off') return;
      if (permission === SYSTEM_PERMISSION.denied || permission === SYSTEM_PERMISSION.none) return;
      markAsked();
      // Inside this press: the bridge's listener runs within the gesture.
      void requestPushEnable().then(() => {
        if (systemPermission() === SYSTEM_PERMISSION.granted) setNotify({ system: true });
      });
    };
    const arm = () => {
      // Only once the bridge knows this device can subscribe and has not: «unknown» waits, the rest never asks.
      const state = pushOfferState();
      if (state !== 'off' || armed) return;
      armed = true;
      window.addEventListener('pointerup', ask, { capture: true });
      window.addEventListener('keydown', ask, { capture: true });
    };
    const disarm = () => {
      armed = false;
      window.removeEventListener('pointerup', ask, { capture: true });
      window.removeEventListener('keydown', ask, { capture: true });
    };
    arm();
    const off = onPushOfferState(arm);
    return () => {
      off();
      disarm();
    };
  }, []);
};
