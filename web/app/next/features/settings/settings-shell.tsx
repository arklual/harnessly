// The redesigned 7-section Settings frame (Sinopia board #139 «Настройки — новое меню», HRN-1874):
// 3 groups (Models, Connections, Environment / App: Interface, Notifications / System: Virtual machines, Advanced),
// smooth collapsible sub-items for Models and Virtual machines, Team Hub + account card at the bottom of the menu,
// and mobile slide-over layout.
import '@/next/styles/settings.css';
import '@/next/styles/settings-changes.css';
import '@/next/styles/settings-redesign.css';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/next/i18n';
import type { SettingsSection } from '@/next/routes/routes';
import Icon from '@/next/ui/icon';

export interface ISettingsNavChild {
  id: string;
  label: string;
  section: SettingsSection;
  item?: string;
  agent?: string;
  badge?: string;
  icon?: string;
  isAdd?: boolean;
  dividerBefore?: boolean;
}

export interface ISettingsAccountFoot {
  name: string;
  hint?: string | null;
  onClick?: () => void;
}

interface INavTopItem {
  id: SettingsSection;
  icon: string;
  expandable?: 'models' | 'hosts';
}

const NAV_GROUPS: readonly { id: string; titleKey: string | null; items: readonly INavTopItem[] }[] = [
  {
    id: 'core',
    titleKey: null,
    items: [
      { id: 'models', icon: 'cpu', expandable: 'models' },
      { id: 'connections', icon: 'plug' },
      { id: 'env', icon: 'box' },
    ],
  },
  {
    id: 'app',
    titleKey: 'next.settings.navGroup.app',
    items: [
      { id: 'look', icon: 'palette' },
      { id: 'notifications', icon: 'bell' },
    ],
  },
  {
    id: 'system',
    titleKey: 'next.settings.navGroup.system',
    items: [
      { id: 'hosts', icon: 'server', expandable: 'hosts' },
      { id: 'more', icon: 'settings-2' },
    ],
  },
];

/** Which top-level nav section owns a given sub-page. */
export const parentSectionOf = (section: SettingsSection): SettingsSection => {
  if (section === 'claude' || section === 'codex' || section === 'antigravity' || section === 'smart')
    return 'models';
  if (section === 'themes' || section === 'voice' || section === 'takes' || section === 'keys') return 'look';
  return section;
};

interface ISettingsShellProps {
  section: SettingsSection;
  item?: string;
  pageOpen: boolean;
  lead?: string;
  /** Custom page title override (e.g., machine name or provider name). */
  title?: string;
  /** Hide the top title when the sub-page renders its own rich header (e.g. VM detail page, board #139). */
  hideTitle?: boolean;
  hidden?: readonly SettingsSection[];
  changed?: readonly SettingsSection[];
  /** Collapsible sub-items under Models (agents, connected API providers, + Add model, Background tasks). */
  modelKids?: readonly ISettingsNavChild[];
  /** Collapsible sub-items under Virtual machines (each machine, + Add machine). */
  hostKids?: readonly ISettingsNavChild[];
  /** Optional Team Hub link shown at the bottom of the left nav when the user has hub access. */
  hubUrl?: string | null;
  /** Optional account summary shown under the Team Hub card. */
  account?: ISettingsAccountFoot | null;
  onPick: (section: SettingsSection, item?: string) => void;
  onBack: () => void;
  onLeave?: () => void;
  island?: ReactNode;
  children: ReactNode;
}

const SettingsShell = ({
  section,
  item,
  pageOpen,
  lead = '',
  title,
  hideTitle = false,
  hidden = [],
  changed = [],
  modelKids = [],
  hostKids = [],
  hubUrl = null,
  account = null,
  onPick,
  onBack,
  onLeave,
  island,
  children,
}: ISettingsShellProps) => {
  const page = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  const isle = useRef<HTMLDivElement>(null);
  const activeParent = parentSectionOf(section);

  // An expandable group defaults open when active; clicking its chevron toggles it without an effect setState.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    models: activeParent === 'models',
    hosts: activeParent === 'hosts',
  });
  const [lastParent, setLastParent] = useState<SettingsSection>(activeParent);
  if (lastParent !== activeParent) {
    setLastParent(activeParent);
    if ((activeParent === 'models' || activeParent === 'hosts') && !expanded[activeParent]) {
      setExpanded((prev) => ({ ...prev, [activeParent]: true }));
    }
  }

  useEffect(() => {
    page.current?.scrollTo({ top: 0 });
  }, [section, item]);

  const hasIsland = Boolean(island);
  useEffect(() => {
    if (!onLeave) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;
      onLeave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onLeave]);
  useEffect(() => {
    const set = root.current;
    const el = isle.current;
    if (!set || !el || !hasIsland || typeof ResizeObserver === 'undefined') return;
    const follow = () =>
      set.style.setProperty('--hx-isle-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    const watcher = new ResizeObserver(follow);
    watcher.observe(el);
    follow();
    return () => {
      watcher.disconnect();
      set.style.removeProperty('--hx-isle-h');
    };
  }, [hasIsland]);

  const kidsFor = (kind?: 'models' | 'hosts'): readonly ISettingsNavChild[] =>
    kind === 'models' ? modelKids : kind === 'hosts' ? hostKids : [];

  const toggleGroup = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  const pageTitle = title ?? t(`next.settings.section.${section}`);
  const hasChangedInGroup = (id: SettingsSection) =>
    changed.some((c) => c === id || parentSectionOf(c) === id);

  return (
    <section className="hx-set" data-page={pageOpen} ref={root}>
      <nav className="hx-set__nav" aria-label={t('next.settings.nav')}>
        <div className="hx-set__nav-head">
          {onLeave && (
            <button
              type="button"
              className="hx-head-btn hx-set__leave"
              aria-label={t('next.settings.leave')}
              onClick={onLeave}
            >
              <Icon name="chevron-left" />
            </button>
          )}
          <span className="hx-set__h1">{t('next.settings.title')}</span>
        </div>

        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((it) => !hidden.includes(it.id));
          if (items.length === 0) return null;
          return (
            <div
              key={group.id}
              className="hx-set__nav-group"
              role="group"
              aria-labelledby={group.titleKey ? `hx-set-nav-${group.id}` : undefined}
            >
              {group.titleKey && (
                <div className="hx-set__nav-caption" id={`hx-set-nav-${group.id}`}>
                  {t(group.titleKey)}
                </div>
              )}
              {items.map((it) => {
                const kids = kidsFor(it.expandable);
                const hasKids = kids.length > 0;
                const isOpen = hasKids && Boolean(expanded[it.id]);
                const isCurrent = section === it.id && !item;
                const isParentActive = activeParent === it.id;
                return (
                  <div key={it.id}>
                    <button
                      type="button"
                      className="hx-set__nav-item"
                      data-id={it.id}
                      data-open={isOpen || undefined}
                      aria-current={isCurrent || (!hasKids && isParentActive) ? true : undefined}
                      onClick={() => {
                        if (hasKids && isCurrent) {
                          toggleGroup(it.id);
                          return;
                        }
                        if (hasKids) setExpanded((prev) => ({ ...prev, [it.id]: true }));
                        onPick(it.id);
                      }}
                    >
                      <span className="hx-set__nav-ic">
                        <Icon name={it.icon} size="sm" />
                      </span>
                      <span className="hx-set__nav-label">{t(`next.settings.section.${it.id}`)}</span>
                      {hasChangedInGroup(it.id) && !isParentActive && (
                        <span
                          className="hx-set__nav-dot"
                          role="img"
                          aria-label={t('next.settingsChanges.dot')}
                        />
                      )}
                      {hasKids ? (
                        <span
                          className="hx-set__nchev-b"
                          role="presentation"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleGroup(it.id);
                          }}
                        >
                          <Icon name="chevron-right" size="sm" className="hx-set__nchev" />
                        </span>
                      ) : (
                        <Icon name="chevron-right" size="sm" className="hx-set__nav-chev" />
                      )}
                    </button>

                    {hasKids && (
                      <div className="hx-set__kwrap" data-open={isOpen}>
                        <div>
                          <div className="hx-set__kids">
                            {kids.map((kid) => {
                              const kidCurrent =
                                kid.item !== undefined
                                  ? section === kid.section && item === kid.item
                                  : section === kid.section && !item;
                              return (
                                <div key={kid.id}>
                                  {kid.dividerBefore && <div className="hx-set__kdiv" />}
                                  <button
                                    type="button"
                                    className="hx-set__nav-item"
                                    data-id={kid.id}
                                    data-add={kid.isAdd || undefined}
                                    aria-current={kidCurrent ? true : undefined}
                                    onClick={() => onPick(kid.section, kid.item)}
                                  >
                                    <span className="hx-set__nav-ic">
                                      {kid.agent ? (
                                        <i className="hx-agent" data-agent={kid.agent} aria-hidden="true" />
                                      ) : kid.badge ? (
                                        <span className="hx-set__kg" aria-hidden="true">
                                          {kid.badge}
                                        </span>
                                      ) : (
                                        <Icon name={kid.icon ?? 'circle'} size="sm" />
                                      )}
                                    </span>
                                    <span className="hx-set__nav-label">{kid.label}</span>
                                    {changed.includes(kid.section) && !kidCurrent && (
                                      <span
                                        className="hx-set__nav-dot"
                                        role="img"
                                        aria-label={t('next.settingsChanges.dot')}
                                      />
                                    )}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        {(hubUrl || account) && (
          <div className="hx-set__navbot">
            {hubUrl && (
              <a className="hx-set__hub" href={hubUrl} target="_blank" rel="noreferrer">
                <span className="hx-set__hub-ic">
                  <Icon name="layout-dashboard" size="sm" />
                </span>
                <span className="hx-set__hub-t">
                  {t('next.settings.nav.hubTitle')}
                  <small>{t('next.settings.nav.hubSub')}</small>
                </span>
                <Icon name="arrow-up-right" size="sm" />
              </a>
            )}
            {account && (
              <button type="button" className="hx-set__navfoot" onClick={account.onClick}>
                <span className="hx-set__navfoot-av">{(account.name.trim()[0] || '?').toUpperCase()}</span>
                <span className="hx-set__navfoot-info">
                  <span>{account.name}</span>
                  {account.hint && <small>{account.hint}</small>}
                </span>
              </button>
            )}
          </div>
        )}
      </nav>

      <div className="hx-set__page" ref={page}>
        <div key={`${section}:${item ?? ''}`} className="hx-set__page-in" data-sec={section}>
          {!hideTitle && (
            <div className="hx-set__head">
              <button
                type="button"
                className="hx-head-btn hx-set__back"
                aria-label={t('next.settings.back')}
                onClick={onBack}
              >
                <Icon name="chevron-left" />
              </button>
              <div className="hx-set__titles">
                <h2 className="hx-set__title">{pageTitle}</h2>
                {lead && <p className="hx-set__lead">{lead}</p>}
              </div>
            </div>
          )}
          {children}
        </div>
      </div>
      {island && (
        <div className="hx-set__isle" ref={isle}>
          {island}
        </div>
      )}
    </section>
  );
};

export default SettingsShell;
