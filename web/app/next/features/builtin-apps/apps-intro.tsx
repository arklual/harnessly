// «Появились доски и документы»: a window at the top of the page, once per person in this browser, the first time
// they come after the update that brought the two apps, and only when they have at least one of them. It waits for
// «Что нового» and the welcome of a first launch to go, blocks nothing, and never comes back once put away.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { introSeen, markIntroSeen, type IBuiltInApp } from '@/next/features/builtin-apps/model';
import { t } from '@/next/i18n';
import { Button } from '@/next/ui/button';
import Icon from '@/next/ui/icon';
import { usePortalContainer } from '@/next/ui/portal';
import { usePresence } from '@/next/ui/presence';
import '@/next/styles/builtin-apps.css';

const EXIT_MS = 280;
const SETTLE_MS = 1200;
const TICK_MS = 500;
/** The cards that go first: this one waits until they are closed. */
const AHEAD = '.hx-news, .hx-learn-hello';

interface IAppsIntroProps {
  /** The page is up. */
  ready: boolean;
  /** The built-in apps the person has on. */
  apps: readonly IBuiltInApp[];
  onOpen: (app: IBuiltInApp) => void;
}

const AppsIntro = ({ ready, apps, onOpen }: IAppsIntroProps) => {
  const container = usePortalContainer();
  const [due, setDue] = useState(false);
  const [closed, setClosed] = useState(false);
  const any = apps.length > 0;

  useEffect(() => {
    if (!ready || !any || introSeen()) return;
    let timer = 0;
    const wait = () => {
      timer = window.setTimeout(() => (document.querySelector(AHEAD) ? wait() : setDue(true)), TICK_MS);
    };
    timer = window.setTimeout(wait, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [ready, any]);

  const { value, state } = usePresence(due && !closed && any ? apps : null, EXIT_MS);
  const host = container?.current;
  if (!value || !host) return null;

  const close = () => {
    markIntroSeen();
    setClosed(true);
  };

  return createPortal(
    <section
      className="hx-bapps-intro"
      role="dialog"
      aria-labelledby="hx-bapps-intro-title"
      data-state={state}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
      }}
    >
      <button
        type="button"
        className="hx-bapps-intro__x"
        aria-label={t('next.apps.builtin.close')}
        onClick={close}
      >
        <Icon name="x" size="sm" />
      </button>
      <h2 id="hx-bapps-intro-title" className="hx-bapps-intro__title">
        {t('next.apps.builtin.intro.title')}
      </h2>
      <p className="hx-bapps-intro__text">{t('next.apps.builtin.intro.text')}</p>
      <div className="hx-bapps-intro__acts">
        {value.map((app) => (
          <Button
            key={app.id}
            size="sm"
            icon={app.icon}
            onClick={() => {
              close();
              onOpen(app);
            }}
          >
            {t(`next.apps.builtin.${app.key}.open`)}
          </Button>
        ))}
        <Button size="sm" variant="primary" onClick={close}>
          {t('next.apps.builtin.ok')}
        </Button>
      </div>
    </section>,
    host,
  );
};

export default AppsIntro;
