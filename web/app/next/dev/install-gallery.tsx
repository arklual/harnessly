// ?dev=install: the install sheet of a phone's browser tab, on an iPhone (the steps) and on Android (one tap).
// &p=android for Android, &lang=en, &theme=light.
import { useLayoutEffect, useRef, useState } from 'react';
import InstallSheet from '@/next/features/install/install-sheet';
import { INSTALL_PLATFORM } from '@/next/stores/install-offer';
import { pinLocale } from '@/next/i18n';
import { PortalContext } from '@/next/ui/portal';
import '@/next/styles/tokens.css';
import '@/next/styles/motion.css';
import '@/next/styles/icons.css';
import '@/next/styles/ui.css';
import '@/next/styles/base.css';
import '@/next/styles/shell.css';

const params = new URLSearchParams(window.location.search);
pinLocale(params.get('lang') === 'en' ? 'en' : 'ru');
const THEME = params.get('theme') === 'light' ? 'light' : 'dark';
const ANDROID = params.get('p') === 'android';

const InstallGallery = () => {
  const [open, setOpen] = useState(true);
  const portal = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = THEME;
    root.dataset.hxTheme = THEME;
    root.classList.toggle('dark', THEME === 'dark');
  }, []);
  return (
    <PortalContext.Provider value={portal}>
      <div className="hx-root" style={{ minHeight: '100vh', background: 'var(--hx-bg)' }}>
        <button type="button" onClick={() => setOpen(true)} style={{ margin: 16 }}>
          open
        </button>
        <InstallSheet
          open={open}
          platform={ANDROID ? INSTALL_PLATFORM.android : INSTALL_PLATFORM.ios}
          onInstall={ANDROID ? () => Promise.resolve(false) : null}
          onLater={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
        <div ref={portal} />
      </div>
    </PortalContext.Provider>
  );
};

export default InstallGallery;
