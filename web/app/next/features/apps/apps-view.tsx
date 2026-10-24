// The Apps screen of «More» (the design's .hx-feedapp): the tasks and merge requests worth taking into work, from the
// apps the machine reads. A row is picked with its check; the bar under the list takes the picked ones into a new chat,
// and so does the row's own «To chat». An app the machine cannot read says why instead of an empty list.
import '@/next/styles/apps.css';

import type { KeyboardEvent, ReactNode } from 'react';
import { barText, APP_TABS, rowMeta, rowsOf, rowTag } from '@/next/features/apps/model';
import { plural, t } from '@/next/i18n';
import type { AppFeed, AppId, AppRow, AppSection, AppsFeed } from '@/next/protocol/v2';
import { Button } from '@/next/ui/button';
import Icon from '@/next/ui/icon';
import { usePresence } from '@/next/ui/presence';
import { Skeleton } from '@/next/ui/skeleton';
import Swap from '@/next/ui/swap';

/** The bar's exit, as long as hx-feedapp-bar-out in apps.css. */
const BAR_EXIT_MS = 220;
/** Rows of a section take this many places of the cascade (--j of the design). */
const SECTION_PLACES = 3;

export interface IAppsViewProps {
  /** What the machine read; null while it is asked. */
  feed: AppsFeed | null;
  /** Why the machine could not be asked at all, in words. */
  error: string | null;
  tab: AppId;
  onTab: (tab: AppId) => void;
  /** The keys of the picked rows. */
  picked: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onClear: () => void;
  /** Takes rows of the tab into a new chat. */
  onChat: (rows: AppRow[]) => void;
  onRetry: () => void;
  onOpenDrawer: () => void;
  /** Opens the Settings page of the connected apps. */
  onSettings: () => void;
  now: number;
}

interface IRowProps {
  app: AppId;
  section: AppSection;
  row: AppRow;
  place: number;
  on: boolean;
  now: number;
  onToggle: (key: string) => void;
  onChat: (row: AppRow) => void;
}

const Row = ({ app, section, row, place, on, now, onToggle, onChat }: IRowProps) => {
  const meta = rowMeta(app, section.id, row, now);
  const tag = rowTag(row);
  const toggle = () => onToggle(row.key);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    toggle();
  };
  return (
    <div
      className="hx-feedapp__row"
      role="checkbox"
      tabIndex={0}
      aria-checked={on}
      ref={(element) => element?.style.setProperty('--j', String(place))}
      onClick={toggle}
      onKeyDown={onKey}
    >
      <span className="hx-feedapp__check" aria-hidden="true">
        <Icon name="check" size="sm" />
      </span>
      <span className="hx-feedapp__txt">
        <span className="hx-feedapp__name">
          <span className="hx-feedapp__id">{row.id}</span>
          <span className="hx-feedapp__t">{row.title}</span>
        </span>
        {meta && <span className="hx-feedapp__meta">{meta}</span>}
      </span>
      {tag && (
        <span className="hx-feedapp__tag" data-tone={row.tone ?? undefined}>
          {tag}
        </span>
      )}
      <button
        type="button"
        className="hx-feedapp__go"
        aria-label={t('next.apps.chatAria')}
        onClick={(event) => {
          event.stopPropagation();
          onChat(row);
        }}
      >
        <Icon name="message-square-plus" size="sm" />
        <span>{t('next.apps.chat')}</span>
      </button>
    </div>
  );
};

interface INoteProps {
  icon: string;
  title: string;
  text: string;
  onRetry?: () => void;
}

/** In place of the list: the app is not connected, or the answer did not come. */
const Note = ({ icon, title, text, onRetry }: INoteProps) => (
  <div className="hx-feedapp__note" role="status">
    <span className="hx-feedapp__note-icon" aria-hidden="true">
      <Icon name={icon} />
    </span>
    <span className="hx-feedapp__note-title">{title}</span>
    <p className="hx-feedapp__note-text">{text}</p>
    {onRetry && (
      <Button size="sm" icon="rotate-ccw" onClick={onRetry}>
        {t('next.apps.retry')}
      </Button>
    )}
  </div>
);

/** What an app that is not ready says: no address, no token, a refused token, or no answer. */
const appNote = (app: AppFeed, onRetry: () => void) => {
  const host = app.host ?? t(`next.apps.tab.${app.id}`);
  switch (app.reason) {
    case 'not-configured':
      return (
        <Note
          icon="app-window"
          title={t('next.apps.off.title')}
          text={t(`next.apps.off.notConfigured.${app.id}`)}
        />
      );
    case 'no-token':
      return (
        <Note
          icon="key-round"
          title={t('next.apps.off.title')}
          text={t(`next.apps.off.noToken.${app.id}`, { host })}
          onRetry={onRetry}
        />
      );
    case 'denied':
    case 'unreachable':
      return (
        <Note
          icon="triangle-alert"
          title={t('next.apps.failed.title')}
          text={t(`next.apps.failed.${app.reason}`, { host })}
          onRetry={onRetry}
        />
      );
    default:
      return null;
  }
};

const Loading = () => (
  <div className="hx-feedapp__sk-list" aria-hidden="true">
    <Skeleton className="hx-feedapp__sk" />
    <Skeleton className="hx-feedapp__sk" />
    <Skeleton className="hx-feedapp__sk" />
  </div>
);

const AppsView = ({
  feed,
  error,
  tab,
  onTab,
  picked,
  onToggle,
  onClear,
  onChat,
  onRetry,
  onOpenDrawer,
  onSettings,
  now,
}: IAppsViewProps) => {
  const app = feed?.apps.find((item) => item.id === tab) ?? null;
  const rows = app ? rowsOf(app) : [];
  const chosen = rows.filter((row) => picked.has(row.key));
  const bar = usePresence(chosen.length > 0 ? barText(tab, chosen) : null, BAR_EXIT_MS);

  // null is loading: the skeleton stands where the list will be and gives way to it.
  let body: ReactNode = null;
  if (error)
    body = <Note icon="triangle-alert" title={t('next.apps.loadFailed')} text={error} onRetry={onRetry} />;
  else if (app && app.state !== 'ready') body = appNote(app, onRetry);
  else if (app && feed)
    body = (
      <>
        {app.sections.map((section, si) => (
          <div className="hx-feedapp__sec" key={section.id}>
            <div className="hx-feedapp__sec-head">
              <span className="hx-feedapp__sec-title">{t(`next.apps.section.${section.id}`)}</span>
              {section.id === 'stale' && (
                <span className="hx-feedapp__sec-hint">{plural(feed.staleDays, 'next.apps.hint.stale')}</span>
              )}
            </div>
            <div className="hx-feedapp__list">
              {section.rows.length === 0 && (
                <p className="hx-feedapp__empty">{t(`next.apps.empty.${section.id}`)}</p>
              )}
              {section.rows.map((row, j) => (
                <Row
                  key={row.key}
                  app={tab}
                  section={section}
                  row={row}
                  place={si * SECTION_PLACES + j}
                  on={picked.has(row.key)}
                  now={now}
                  onToggle={onToggle}
                  onChat={(one) => onChat([one])}
                />
              ))}
            </div>
          </div>
        ))}
      </>
    );

  return (
    <section className="hx-feedapp">
      <div className="hx-feedapp__in">
        <div className="hx-feedapp__head">
          <button
            type="button"
            className="hx-head-btn hx-feedapp__menu"
            aria-label={t('next.apps.menu')}
            onClick={onOpenDrawer}
          >
            <Icon name="menu" />
          </button>
          <h1 className="hx-feedapp__title">{t('next.apps.title')}</h1>
          <span className="hx-spacer" />
          <button
            type="button"
            className="hx-head-btn hx-tipped"
            aria-label={t('next.apps.settings')}
            onClick={onSettings}
          >
            <Icon name="settings-2" size="sm" />
            <span className="hx-tip" data-pos="below" data-align="end">
              {t('next.apps.settings')}
            </span>
          </button>
        </div>
        <div className="hx-feedapp__tabs" role="tablist">
          {APP_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="hx-feedapp__tab"
              role="tab"
              aria-selected={item.id === tab}
              onClick={() => onTab(item.id)}
            >
              <Icon name={item.icon} size="sm" />
              {t(`next.apps.tab.${item.id}`)}
            </button>
          ))}
        </div>
        <p className="hx-feedapp__lead">{t(`next.apps.lead.${tab}`)}</p>
        <Swap ready={body !== null} skeleton={<Loading />}>
          {body}
        </Swap>
      </div>
      {bar.value !== null && (
        <div
          className="hx-feedapp__bar"
          data-state={bar.state}
          role="region"
          aria-label={t('next.apps.selected')}
          inert={bar.state === 'closing' || undefined}
        >
          <span className="hx-feedapp__bar-txt">{bar.value}</span>
          <button type="button" className="hx-feedapp__bar-x" onClick={onClear}>
            {t('next.apps.clear')}
          </button>
          <Button variant="primary" icon="message-square-plus" onClick={() => onChat(chosen)}>
            {t('next.apps.discuss')}
          </Button>
        </div>
      )}
    </section>
  );
};

export default AppsView;
