// The offer to turn notifications on for this device, in the chat (HRN-1811): one tap asks the browser and subscribes
// (a browser lets a page ask only from a tap). It stands in a chat while this device gets no push from the machine:
// on its own until «Not now» (a week), and again when the chat's agent asks (harnessly push ask) or proposes a send
// while no device would hear of it. A tab of Safari on an iPhone cannot subscribe: it is told how to install the app.
import { useState, useSyncExternalStore } from 'react';
import { t } from '@/next/i18n';
import {
  isAppleMobile,
  offerSnoozed,
  onPushOfferState,
  pushOfferState,
  requestPushEnable,
  snoozeOffer,
} from '@/next/stores/push-offer';
import PushTelegramLink from '@/next/bindings/push-telegram';
import {
  installPlatform,
  installSnoozed,
  openInstallSheet,
  snoozeInstall,
} from '@/next/stores/install-offer';
import { Button } from '@/next/ui/button';
import '@/next/styles/settings-changes.css';

const usePushOfferState = () =>
  useSyncExternalStore(onPushOfferState, pushOfferState, () => 'unknown' as const);

interface IPushOfferProps {
  /** Why it stands now beyond the plain offer: the agent asked (its words) or a send waits; '' for the plain offer. */
  reason: string;
  /** The words of the agent that asked, if it did. */
  why: string;
  /** A send of this chat waits for the person's yes and no device would hear of it. */
  forSend: boolean;
}

/** Safari on a Mac: its own place for a site's notifications. */
const isDesktopSafari = () =>
  typeof navigator !== 'undefined' &&
  /Safari\//.test(navigator.userAgent) &&
  !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS/.test(navigator.userAgent) &&
  !isAppleMobile();

export const PushOffer = (props: IPushOfferProps) =>
  installPlatform() !== null ? <InstallCard {...props} /> : <PushCard {...props} />;

/** A phone's browser tab: notifications come to the installed app, so the offer is to install it. */
const InstallCard = ({ reason, why, forSend }: IPushOfferProps) => {
  const [hidden, setHidden] = useState(false);
  if (hidden || (reason === '' && installSnoozed())) return null;
  const lead = why || (forSend ? t('next.connectors.push.forSend') : t('next.connectors.push.lead'));
  return (
    <section className="hx-setask" aria-label={t('next.install.title')}>
      <div className="hx-setask__text">
        <span className="hx-setask__lead">{lead}</span>
        <strong className="hx-setask__title">{t('next.install.cardTitle')}</strong>
        <span className="hx-setask__why">{t('next.install.cardWhy')}</span>
      </div>
      <div className="hx-setask__acts">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            if (reason === '') snoozeInstall();
            setHidden(true);
          }}
        >
          {t('next.connectors.push.notNow')}
        </Button>
        <Button size="sm" variant="primary" onClick={openInstallSheet}>
          {t('next.install.install')}
        </Button>
      </div>
    </section>
  );
};

const PushCard = ({ reason, why, forSend }: IPushOfferProps) => {
  const state = usePushOfferState();
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState(offerSnoozed);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [telegram, setTelegram] = useState(false);
  const [steps, setSteps] = useState(false);

  if (state !== 'off' && state !== 'needs-install' && state !== 'denied') return null;
  if (hiddenFor === reason || (reason === '' && snoozed)) return null;

  const notNow = () => {
    if (reason === '') {
      snoozeOffer();
      setSnoozed(true);
    }
    setHiddenFor(reason);
  };
  const enable = () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    // Straight from the tap: the bridge's listener runs inside this click.
    void requestPushEnable().then((result) => {
      setBusy(false);
      if (result.state !== 'on' && result.state !== 'denied')
        setFailure(result.error ?? t('next.connectors.push.failed'));
      setTelegram(result.telegram === true);
    });
  };

  const lead = why || (forSend ? t('next.connectors.push.forSend') : t('next.connectors.push.lead'));
  let hint = '';
  if (state === 'needs-install') hint = t('next.connectors.push.install');
  else if (state === 'denied') {
    if (isAppleMobile()) hint = t('next.connectors.push.deniedApple');
    else if (isDesktopSafari()) hint = t('next.connectors.push.deniedSafari');
    else hint = t('next.connectors.push.denied');
  }
  // Each state has its step: allow (off), the way to an installed app (an iPhone's Safari tab cannot get push), a
  // look again once the person allowed it in the browser (denied); Telegram stays the way that works everywhere.
  const recheck = () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    void requestPushEnable().then((result) => {
      setBusy(false);
      if (result.state === 'denied') setFailure(t('next.connectors.push.stillDenied'));
      setTelegram(result.telegram === true);
    });
  };

  return (
    <section className="hx-setask" aria-label={t('next.connectors.push.aria')}>
      <div className="hx-setask__text">
        <span className="hx-setask__lead">{lead}</span>
        <strong className="hx-setask__title">{t('next.connectors.push.title')}</strong>
        {hint !== '' && <span className="hx-setask__why">{hint}</span>}
        {state === 'needs-install' && steps && (
          <ol className="hx-setask__steps">
            <li>{t('next.connectors.push.step1')}</li>
            <li>{t('next.connectors.push.step2')}</li>
            <li>{t('next.connectors.push.step3')}</li>
          </ol>
        )}
      </div>
      {(state === 'needs-install' || state === 'denied') && <PushTelegramLink />}
      {failure && (
        <p className="hx-setask__fail" role="alert">
          {failure}
        </p>
      )}
      {failure && telegram && <PushTelegramLink />}
      <div className="hx-setask__acts">
        <Button size="sm" variant="ghost" disabled={busy} onClick={notNow}>
          {t('next.connectors.push.notNow')}
        </Button>
        {state === 'off' && (
          <Button size="sm" variant="primary" busy={busy} disabled={busy} onClick={enable}>
            {t('next.connectors.push.enable')}
          </Button>
        )}
        {state === 'needs-install' && !steps && (
          <Button size="sm" variant="primary" onClick={() => setSteps(true)}>
            {t('next.connectors.push.how')}
          </Button>
        )}
        {state === 'denied' && (
          <Button size="sm" variant="primary" busy={busy} disabled={busy} onClick={recheck}>
            {t('next.connectors.push.recheck')}
          </Button>
        )}
      </div>
    </section>
  );
};
