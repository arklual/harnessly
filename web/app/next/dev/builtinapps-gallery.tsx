// «Доски» and «Документы» on their own, for the eye and for screenshots: ?dev=builtinapps&view=intro|welcome|settings.
// ?theme=light|dark&lang=en|ru pick the look. Forgets what was seen on every load. Never part of a production path.
import '@/next/styles/tokens.css';
import '@/next/styles/base.css';
import '@/next/styles/shell.css';
import '@/next/styles/ui.css';
import '@/next/styles/icons.css';
import '@/next/styles/settings.css';
import './builtinapps-gallery.css';

import { useEffect, useRef, useState } from 'react';
import AppsIntro from '@/next/features/builtin-apps/apps-intro';
import BuiltInRows from '@/next/features/builtin-apps/builtin-rows';
import { BUILTIN_APPS, type IBuiltInApp } from '@/next/features/builtin-apps/model';
import LearnWelcome from '@/next/features/learn/learn-welcome';
import { Group } from '@/next/features/settings/rows';
import { pinLocale, t } from '@/next/i18n';
import { PortalContext } from '@/next/ui/portal';
import { toast, ToastHost } from '@/next/ui/toast';
import { useRouter } from '@/platform/router';

const START: IBuiltInApp[] = BUILTIN_APPS.map((app) => ({ ...app, on: true, locked: false }));

const BuiltInAppsGallery = () => {
  const { query } = useRouter();
  const theme = query.theme === 'dark' ? 'dark' : 'light';
  const view = query.view === 'welcome' || query.view === 'settings' ? query.view : 'intro';
  pinLocale(query.lang === 'en' ? 'en' : 'ru');
  const portalRef = useRef<HTMLDivElement>(null);
  const [apps, setApps] = useState(START);
  // Forgotten before the cards first look, so they always come.
  const [ready] = useState(() => {
    try {
      window.localStorage.removeItem('hx:builtin-apps-intro');
      window.localStorage.removeItem('hx:learn-welcome');
    } catch {
      // Storage blocked: the cards show anyway.
    }
    return true;
  });

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
  }, [theme]);

  const onSwitch = async (app: IBuiltInApp, on: boolean) => {
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    setApps((list) => list.map((item) => (item.id === app.id ? { ...item, on } : item)));
  };

  return (
    <PortalContext value={portalRef}>
      <div className="hx-root">
        <div ref={portalRef} />
        {view === 'intro' && (
          <AppsIntro
            ready={ready}
            apps={apps.filter((app) => app.on)}
            onOpen={(app) => toast(t(`next.apps.builtin.${app.key}.open`))}
          />
        )}
        {view === 'welcome' && <LearnWelcome fresh={ready} apps={apps} onSwitchApp={onSwitch} />}
        {view === 'settings' && (
          <div className="hx-bapps-gallery">
            <Group title={t('next.apps.builtin.title')}>
              <BuiltInRows apps={apps} onSwitch={onSwitch} />
            </Group>
          </div>
        )}
        <ToastHost />
      </div>
    </PortalContext>
  );
};

export default BuiltInAppsGallery;
