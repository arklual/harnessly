// «Установите harnessly»: the onboarding of the app on a phone (a PWA on the Home Screen). What it gives (notifications
// when an agent is done or someone calls you, an instant start from the cache, the whole screen), then the way there:
// Android's own install prompt in one tap where the browser offers it, the Home Screen steps everywhere else (an
// iPhone's Safari, a browser without the prompt). It comes by itself once in a while on a phone's browser tab, and from
// the offers in a chat and in Settings → Notifications.
import { useEffect, useState } from 'react';
import Sheet from '@/next/ui/sheet';
import Icon from '@/next/ui/icon';
import { Button } from '@/next/ui/button';
import { t } from '@/next/i18n';
import { INSTALL_PLATFORM, type TInstallPlatform } from '@/next/stores/install-offer';
import '@/next/styles/install.css';

export interface IInstallSheetProps {
  open: boolean;
  platform: TInstallPlatform;
  /** The browser can install in one tap (Chromium's prompt); null when it cannot. */
  onInstall: (() => Promise<boolean>) | null;
  onLater: () => void;
  onClose: () => void;
}

const PERKS = [
  { icon: 'bell-ring', key: 'next.install.perk.notices' },
  { icon: 'zap', key: 'next.install.perk.fast' },
  { icon: 'maximize-2', key: 'next.install.perk.full' },
] as const;

/** The steps by hand, with the glyph the browser draws for each. */
const stepsOf = (platform: TInstallPlatform) =>
  platform === INSTALL_PLATFORM.ios
    ? [
        { icon: 'share', key: 'next.install.ios.step1' },
        { icon: 'square-plus', key: 'next.install.ios.step2' },
        { icon: 'smartphone', key: 'next.install.ios.step3' },
      ]
    : [
        { icon: 'ellipsis-vertical', key: 'next.install.android.step1' },
        { icon: 'square-plus', key: 'next.install.android.step2' },
        { icon: 'smartphone', key: 'next.install.android.step3' },
      ];

const InstallSheet = ({ open, platform, onInstall, onLater, onClose }: IInstallSheetProps) => {
  const [busy, setBusy] = useState(false);
  // The steps by hand: where the browser offers no install dialog, or the person closed it.
  const [declined, setDeclined] = useState(false);
  const manual = onInstall === null || declined;
  // The step in focus walks through them, so the eye follows where to tap.
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!open || !manual) return;
    const id = window.setInterval(() => setAt((n) => (n + 1) % 3), 1800);
    return () => window.clearInterval(id);
  }, [open, manual]);
  const install = async () => {
    if (!onInstall || busy) return;
    setBusy(true);
    const done = await onInstall().catch(() => false);
    setBusy(false);
    if (done) onClose();
    else setDeclined(true);
  };
  return (
    <Sheet open={open} onClose={onClose} label={t('next.install.title')} className="hx-install">
      <div className="hx-install__hero">
        <div className="hx-install__app" aria-hidden="true">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={64} height={64} />
          <span className="hx-install__glow" />
        </div>
        <h2 className="hx-install__title">{t('next.install.title')}</h2>
        <p className="hx-install__lead">{t('next.install.lead')}</p>
      </div>
      <ul className="hx-install__perks">
        {PERKS.map((p, i) => (
          <li key={p.key} className="hx-install__perk" data-i={i}>
            <span className="hx-install__perk-ic">
              <Icon name={p.icon} size="sm" />
            </span>
            <span>{t(p.key)}</span>
          </li>
        ))}
      </ul>
      {manual && (
        <ol className="hx-install__steps" aria-label={t('next.install.howTitle')}>
          {stepsOf(platform).map((s, i) => (
            <li key={s.key} className="hx-install__step" data-on={i === at || undefined}>
              <span className="hx-install__num">{i + 1}</span>
              <span className="hx-install__step-text">{t(s.key)}</span>
              <span className="hx-install__step-ic">
                <Icon name={s.icon} size="sm" />
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="hx-install__acts">
        {!manual && (
          <Button variant="primary" busy={busy} disabled={busy} onClick={() => void install()}>
            {t('next.install.install')}
          </Button>
        )}
        <Button variant="ghost" onClick={onLater}>
          {t('next.install.later')}
        </Button>
      </div>
      {platform === INSTALL_PLATFORM.ios && manual && (
        <span className="hx-install__arrow" aria-hidden="true" />
      )}
    </Sheet>
  );
};

export default InstallSheet;
