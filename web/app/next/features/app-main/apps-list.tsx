// The installed apps, /apps: a grid of cards, each opens the app as the main thing, in the chat it was last on in (or
// alone). A card says in words where the app works and, only when the person has to act, what is missing; its «details»
// button opens a side sheet with the version, the rights the app has and the switch of a team app (or of the
// organization's environment app). The header holds the search over all the catalogs and «Создать приложение»; the
// debug and safe mode switches sit in its «…» menu. With no apps there is an empty state and a few catalog apps under it.
import { useState, type ReactNode } from 'react';
import { Menu } from '@base-ui/react/menu';
import MenuPanel, { useMenuActions } from '@/next/ui/menu-panel';
import AppTile, { whereOf } from '@/next/features/app-catalog/app-tile';
import { matches } from '@/next/features/app-catalog/apps-catalog';
import { toast } from '@/next/ui/toast';
import Icon from '@/next/ui/icon';
import Sheet from '@/next/ui/sheet';
import Switch from '@/next/ui/switch';
import { Button, RoundButton } from '@/next/ui/button';
import { Skeleton } from '@/next/ui/skeleton';
import { APP_REASON, APP_STATE, type IInstalledApp } from '@/next/features/app-views/api';
import AccessList from '@/next/features/app-consent/access-list';
import ConsentSheet from '@/next/features/app-consent/consent-sheet';
import ConsentBlock from '@/next/features/app-consent/consent-block';
import type { ITeamState } from '@/next/features/app-catalog/use-team';
import { ROW_ACTION, rowsOf, type ICatalogRow } from '@/next/features/app-catalog/model';
import { t } from '@/next/i18n';
import { setAppsDebug, useAppsDebug } from '@/next/features/app-views/debug-mode';
import '@/next/styles/app-main.css';

export interface IAppsListProps {
  /** null while they load. */
  apps: readonly IInstalledApp[] | null;
  error: string | null;
  onOpen: (app: IInstalledApp) => void;
  onOpenDrawer: () => void;
  /** «How to write an app»: the documentation. */
  onHelp: () => void;
  /** «Создать приложение»: a new chat with the agent and the skill of apps. */
  onCreate: () => void;
  /** The header's search over the apps and the catalogs; the catalogs under the list read the same words. */
  query: string;
  onQuery: (query: string) => void;
  /** The catalogs have something for the search: «nothing found» is not said then. */
  elsewhere?: boolean;
  /** The team's apps and the person's switches of them; absent for a machine in no team. */
  team?: ITeamState;
  /** Under the list: the catalogs. */
  footer?: ReactNode;
  /** Turns the environment's app off (or on again) for the person; it rejects with the text to show. */
  onEnvMute?: (app: IInstalledApp, mute: boolean) => Promise<void>;
  /** Safe mode, when the machine tells it: new chats start without the apps that are not pinned. */
  safeMode?: boolean;
  /** Turns safe mode on or off; it rejects with the text to show. */
  onSafeMode?: (on: boolean) => Promise<void>;
  /** The install screen's «Установить» / «Обновить» for the version it showed (HRN-849); rejects with the text to show. */
  /** access: the keys the install screen showed; the machine grants only those. */
  onConsent?: (app: IInstalledApp, version: string, access: readonly string[]) => Promise<void>;
  /** Its «Отмена»: a waiting update is dropped, a first install that waited is removed. */
  onDecline?: (app: IInstalledApp) => Promise<void>;
  /** The switch of an app the person installed; rejects with the text to show. */
  onSwitch?: (app: IInstalledApp, on: boolean) => Promise<void>;
}

/** The app or a newer version of it waits for the person's word on what it reaches. */
export const waitsConsent = (app: Pick<IInstalledApp, 'consent' | 'pending'>): boolean =>
  app.consent === true || app.pending !== undefined;

/** Why the app does nothing now, in words; null when it is ready or only turned off (said by its switch). */
export const reasonOf = (app: Pick<IInstalledApp, 'state' | 'reason' | 'detail'>): string | null => {
  if (app.reason === APP_REASON.safe) return t('next.appslist.reason.safe');
  if (app.reason === APP_REASON.consent) return t('next.consent.waits');
  if (app.state === undefined || app.state === APP_STATE.ready || app.state === APP_STATE.disabled)
    return null;
  const detail = app.detail ?? '';
  switch (app.reason) {
    case APP_REASON.secret:
      return t('next.appslist.reason.secret', { names: detail });
    case APP_REASON.connection:
      return t('next.appslist.reason.connection', { names: detail });
    case APP_REASON.host:
      return t('next.appslist.reason.host', { range: detail });
    case APP_REASON.package:
      return t('next.appslist.reason.package');
    default:
      return null;
  }
};

/** The switch of the environment's app: a pinned one cannot be turned off, and says so. */
const EnvSwitch = ({
  app,
  onMute,
}: {
  app: IInstalledApp;
  onMute: (app: IInstalledApp, mute: boolean) => Promise<void>;
}) => {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  if (app.locked) return <p className="hx-appsheet__text">{t('next.appslist.envLocked')}</p>;
  const toggle = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await onMute(app, !app.muted);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : t('next.appslist.envFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <label className="hx-appsheet__switch">
        <span>{t('next.appslist.enabled')}</span>
        <Switch
          label={t('next.appslist.enabled')}
          checked={!app.muted}
          disabled={busy}
          onChange={() => void toggle()}
        />
      </label>
      {failure && (
        <p className="hx-appteam__fail" role="alert">
          {failure}
        </p>
      )}
    </>
  );
};

/** The switch of an app the person installed (HRN-849): one click turns it off everywhere at once. */
const OwnSwitch = ({
  app,
  onSwitch,
}: {
  app: IInstalledApp;
  onSwitch: (app: IInstalledApp, on: boolean) => Promise<void>;
}) => {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const toggle = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await onSwitch(app, app.off === true);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : t('next.appslist.envFailed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <label className="hx-appsheet__switch" title={t('next.consent.offHint')}>
        <span>{t('next.consent.enabled')}</span>
        <Switch
          label={t('next.consent.enabled')}
          checked={app.off !== true}
          disabled={busy}
          onChange={() => void toggle()}
        />
      </label>
      {failure && (
        <p className="hx-appteam__fail" role="alert">
          {failure}
        </p>
      )}
    </>
  );
};

/** The header's «…»: the switches for the people who build apps, out of the way. */
const MoreMenu = ({
  safeMode,
  onSafeMode,
  onHelp,
}: {
  onHelp: () => void;
  safeMode?: boolean;
  onSafeMode?: (on: boolean) => Promise<void>;
}) => {
  const actions = useMenuActions();
  const debug = useAppsDebug();
  const safe = async (on: boolean) => {
    try {
      await onSafeMode?.(on);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('next.appslist.envFailed'), { tone: 'error' });
    }
  };
  return (
    <Menu.Root actionsRef={actions}>
      <Menu.Trigger className="hx-head-btn hx-appslist__more" aria-label={t('next.appslist.more')}>
        <Icon name="ellipsis" />
      </Menu.Trigger>
      <MenuPanel
        actions={actions}
        className="hx-cmenu hx-cmenu--switch"
        label={t('next.appslist.more')}
        side="bottom"
        align="end"
        sideOffset={6}
      >
        <Menu.CheckboxItem
          className="hx-cmenu__item hx-cmenu__item--two"
          checked={debug}
          closeOnClick={false}
          onCheckedChange={(on) => setAppsDebug(on)}
        >
          <span className="hx-cmenu__txt">
            {t('next.appslist.debug')}
            <span className="hx-cmenu__hint">{t('next.appslist.debugHint')}</span>
          </span>
          <Switch label={t('next.appslist.debug')} checked={debug} onChange={() => undefined} />
        </Menu.CheckboxItem>
        <Menu.Item className="hx-cmenu__item" onClick={onHelp}>
          <Icon name="book-open" size="sm" />
          <span className="hx-cmenu__txt">{t('next.appslist.help')}</span>
        </Menu.Item>
        {safeMode !== undefined && onSafeMode && (
          <Menu.CheckboxItem
            className="hx-cmenu__item hx-cmenu__item--two"
            checked={safeMode}
            closeOnClick={false}
            onCheckedChange={(on) => void safe(on)}
          >
            <span className="hx-cmenu__txt">
              {t('next.appslist.safe')}
              <span className="hx-cmenu__hint">{t('next.appslist.safeHint')}</span>
            </span>
            <Switch label={t('next.appslist.safe')} checked={safeMode} onChange={() => undefined} />
          </Menu.CheckboxItem>
        )}
      </MenuPanel>
    </Menu.Root>
  );
};

/** The team's catalog row of an app, when the team has it. */
const teamRow = (team: ITeamState | undefined, app: IInstalledApp): ICatalogRow | null => {
  if (!team?.info || team.info.space === '') return null;
  return rowsOf(team.info).find((row) => row.entry.id === app.id) ?? null;
};

const AppCard = ({
  app,
  row,
  onOpen,
  onDetails,
}: {
  app: IInstalledApp;
  row: ICatalogRow | null;
  onOpen: () => void;
  onDetails: () => void;
}) => (
  <AppTile
    icon={app.icon}
    name={app.name}
    line={app.description}
    where={whereOf(app.targets)}
    note={app.pending !== undefined ? t('next.consent.reviewUpdate') : reasonOf(app)}
    muted={row?.muted || app.muted || app.off}
    onOpen={onOpen}
    corner={
      <RoundButton
        icon="info"
        size="sm"
        variant="ghost"
        className="hx-appcard__more"
        label={t('next.appslist.details', { name: app.name })}
        onClick={onDetails}
      />
    }
  />
);

const AppDetails = ({
  app,
  row,
  team,
  onClose,
  onEnvMute,
  onSwitch,
  onReview,
}: {
  app: IInstalledApp | null;
  row: ICatalogRow | null;
  team?: ITeamState;
  onClose: () => void;
  onEnvMute?: (app: IInstalledApp, mute: boolean) => Promise<void>;
  onSwitch?: (app: IInstalledApp, on: boolean) => Promise<void>;
  onReview?: (app: IInstalledApp) => void;
}) => (
  <Sheet open={app !== null} onClose={onClose} label={app?.name ?? ''} className="hx-appsheet">
    {app && (
      <div className="hx-appsheet__in">
        <div className="hx-appsheet__head">
          <span className="hx-appcard__tile">
            <Icon name={app.icon || 'layout-grid'} />
          </span>
          <span className="hx-appsheet__title">
            <strong>{app.name}</strong>
            <span>
              {t('next.appslist.version', { version: app.version })} · {app.trust}
            </span>
          </span>
        </div>
        {app.description && <p className="hx-appsheet__text">{app.description}</p>}
        {reasonOf(app) !== null && (
          <p className="hx-appteam__fail" role="status">
            {reasonOf(app)}
          </p>
        )}
        {app.pending !== undefined && (
          // What a waiting update adds, as the runtime reads it (HRN-913); a first install's is the «Доступы» below.
          <div className="hx-appsheet__sec">
            <ConsentBlock app={app} />
          </div>
        )}
        {waitsConsent(app) && onReview && (
          <div className="hx-appsheet__sec">
            <Button variant="primary" onClick={() => onReview(app)}>
              {app.pending ? t('next.consent.reviewUpdate') : t('next.consent.review')}
            </Button>
          </div>
        )}
        {!app.env && !row && !app.consent && onSwitch && (
          <div className="hx-appsheet__sec">
            <OwnSwitch app={app} onSwitch={onSwitch} />
          </div>
        )}
        {app.env && onEnvMute && (
          <div className="hx-appsheet__sec">
            <EnvSwitch app={app} onMute={onEnvMute} />
          </div>
        )}
        {!app.env && row && team && row.action !== null && (
          <div className="hx-appsheet__sec">
            {team.info?.role === 'owner' ? (
              <Button
                variant={row.action === ROW_ACTION.install ? 'primary' : 'default'}
                busy={team.busy === app.id}
                onClick={() => void team.act(row)}
              >
                {t(row.action === ROW_ACTION.install ? 'next.appteam.install' : 'next.appteam.uninstall')}
              </Button>
            ) : (
              <label className="hx-appsheet__switch">
                <span>{t('next.appslist.enabled')}</span>
                <Switch
                  label={t('next.appslist.enabled')}
                  checked={!row.muted}
                  disabled={team.busy !== null}
                  onChange={() => void team.act(row)}
                />
              </label>
            )}
            {team.failure && (
              <p className="hx-appteam__fail" role="alert">
                {team.failure}
              </p>
            )}
          </div>
        )}
        <div className="hx-appsheet__sec">
          <h3 className="hx-appsheet__h">{t('next.consent.access')}</h3>
          {app.access ? (
            <AccessList access={app.access} />
          ) : app.permissions.length === 0 ? (
            <p className="hx-appsheet__text">{t('next.inspector.noRights')}</p>
          ) : (
            <ul className="hx-appsheet__chips">
              {app.permissions.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
        {app.mcpServers.length > 0 && (
          <div className="hx-appsheet__sec">
            <h3 className="hx-appsheet__h">{t('next.appslist.servers')}</h3>
            <ul className="hx-appsheet__chips">
              {app.mcpServers.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )}
  </Sheet>
);

const AppsList = ({
  apps,
  error,
  onOpen,
  onOpenDrawer,
  onHelp,
  onCreate,
  query,
  onQuery,
  elsewhere = false,
  team,
  footer,
  onEnvMute,
  safeMode,
  onSafeMode,
  onConsent,
  onDecline,
  onSwitch,
}: IAppsListProps) => {
  const [details, setDetails] = useState<string | null>(null);
  // The app whose install screen is open: a first install that waits, or an update that reaches more.
  const [review, setReview] = useState<string | null>(null);
  const shown = apps?.find((a) => a.id === details) ?? null;
  const reviewed = apps?.find((a) => a.id === review && waitsConsent(a)) ?? null;
  const [closing, setClosing] = useState<IInstalledApp | null>(null);
  // The sheet keeps what it showed while it leaves.
  const onScreen = reviewed ?? closing;
  const closeReview = () => {
    setClosing(reviewed);
    setReview(null);
  };
  const found = (apps ?? []).filter((a) => matches(query, a.name, a.description));
  const searching = query.trim() !== '';
  let body = null;
  if (error) body = <p className="hx-appslist__none">{error}</p>;
  else if (apps === null) {
    body = (
      <div className="hx-appk-grid" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="hx-appk hx-appk--skel" />
        ))}
      </div>
    );
  } else if (apps.length === 0) {
    body = (
      <div className="hx-appslist__empty">
        <h2 className="hx-appslist__lead">{t('next.appslist.none')}</h2>
        <p className="hx-appslist__hint">{t('next.appslist.noneHint')}</p>
        <Button icon="book-open" onClick={onHelp}>
          {t('next.appslist.howOwn')}
        </Button>
        <details className="hx-appslist__dev">
          <summary>{t('next.appslist.devHint')}</summary>
          <code>harnessly app install ./app</code>
        </details>
      </div>
    );
  } else if (found.length > 0) {
    body = (
      <section className="hx-appsec hx-appsec--first" aria-label={t('next.appslist.mine')}>
        <h2 className="hx-appsec__h2">{t('next.appslist.mine')}</h2>
        <div className="hx-appk-grid">
          {found.map((app) => (
            <AppCard
              key={app.id}
              app={app}
              row={teamRow(team, app)}
              onOpen={() => (app.consent && onConsent ? setReview(app.id) : onOpen(app))}
              onDetails={() => setDetails(app.id)}
            />
          ))}
        </div>
      </section>
    );
  } else if (searching && !elsewhere) {
    body = <p className="hx-appslist__none">{t('next.appslist.nothing', { query: query.trim() })}</p>;
  }
  return (
    <div className="hx-appslist">
      <div className="hx-appslist__bar">
        <button
          type="button"
          className="hx-head-btn hx-appmain__menu"
          aria-label={t('next.header.openMenu')}
          onClick={onOpenDrawer}
        >
          <Icon name="menu" />
        </button>
        <h1 className="hx-appslist__h1">{t('next.sidebar.apps')}</h1>
        <label className="hx-appslist__search">
          <Icon name="search" size="sm" />
          <input
            type="search"
            value={query}
            placeholder={t('next.appslist.search')}
            aria-label={t('next.appslist.search')}
            onChange={(e) => onQuery(e.target.value)}
          />
        </label>
        <Button
          variant="primary"
          icon="plus"
          className="hx-appslist__create"
          aria-label={t('next.appslist.create')}
          onClick={onCreate}
        >
          {t('next.appslist.create')}
        </Button>
        <MoreMenu safeMode={safeMode} onSafeMode={onSafeMode} onHelp={onHelp} />
      </div>
      {safeMode && <p className="hx-appslist__hint hx-appslist__safe-on">{t('next.appslist.safeOn')}</p>}
      {body}
      {footer}
      <AppDetails
        app={shown}
        row={shown ? teamRow(team, shown) : null}
        team={team}
        onClose={() => setDetails(null)}
        onEnvMute={onEnvMute}
        onSwitch={onSwitch}
        onReview={
          onConsent
            ? (app) => {
                setDetails(null);
                setReview(app.id);
              }
            : undefined
        }
      />
      {onConsent && (
        <ConsentSheet
          open={reviewed !== null}
          app={onScreen && { ...onScreen, version: onScreen.pending?.version ?? onScreen.version }}
          access={(onScreen?.pending ? onScreen.pending.access : onScreen?.access) ?? []}
          update={onScreen?.pending !== undefined}
          onConfirm={async () => {
            if (!reviewed) return;
            const shown = (reviewed.pending ? reviewed.pending.access : reviewed.access) ?? [];
            await onConsent(
              reviewed,
              reviewed.pending?.version ?? reviewed.version,
              shown.map((a) => a.key),
            );
            closeReview();
          }}
          onCancel={() => {
            if (reviewed && onDecline) void onDecline(reviewed);
            closeReview();
          }}
          onClose={closeReview}
        />
      )}
    </div>
  );
};

export default AppsList;
