// The built-in apps as rows: a name, a line about it, and the one button that puts it on for the person or takes it
// off. A pinned app has no button. Used by the settings and by the welcome of a first launch.
import { useState } from 'react';
import type { IBuiltInApp } from '@/next/features/builtin-apps/model';
import { t } from '@/next/i18n';
import { Button } from '@/next/ui/button';
import Icon from '@/next/ui/icon';
import '@/next/styles/builtin-apps.css';

interface IBuiltInRowsProps {
  apps: readonly IBuiltInApp[];
  /** Puts the app on (on true) or takes it off for the person; rejects with the machine's words. */
  onSwitch: (app: IBuiltInApp, on: boolean) => Promise<void>;
}

const BuiltInRows = ({ apps, onSwitch }: IBuiltInRowsProps) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const act = async (app: IBuiltInApp) => {
    setBusy(app.id);
    setFailure(null);
    try {
      await onSwitch(app, !app.on);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : t('next.apps.builtin.failed'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <ul className="hx-bapps">
        {apps.map((app) => (
          <li key={app.id} className="hx-bapps__row" data-on={app.on}>
            <span className="hx-bapps__ic">
              <Icon name={app.icon} size="sm" />
            </span>
            <span className="hx-bapps__text">
              <span className="hx-bapps__name">{t(`next.apps.builtin.${app.key}.name`)}</span>
              <span className="hx-bapps__sub">{t(`next.apps.builtin.${app.key}.sub`)}</span>
            </span>
            {!app.locked && (
              <Button
                size="sm"
                variant={app.on ? 'ghost' : 'default'}
                busy={busy === app.id}
                disabled={busy !== null && busy !== app.id}
                onClick={() => void act(app)}
              >
                {t(app.on ? 'next.apps.builtin.remove' : 'next.apps.builtin.add')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {failure && (
        <p className="hx-bapps__fail" role="alert">
          {failure}
        </p>
      )}
    </>
  );
};

export default BuiltInRows;
