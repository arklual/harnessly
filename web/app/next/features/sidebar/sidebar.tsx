import { Menu } from '@base-ui/react/menu';
import Logo from '@/next/ui/logo';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import Icon from '@/next/ui/icon';
import { t } from '@/next/i18n';
import { usePortalContainer } from '@/next/ui/portal';
import LoadFailed, { LOAD_FAILED_SIZE } from '@/next/ui/load-failed';
import { useDelayed as useDelayedFlag } from '@/next/ui/skeleton';
import usePendingList from '@/next/ui/use-pending-list';
import ChatRow, {
  type IRowEnter,
  RENAME,
  ROW_VARIANT,
  type IRowHandlers,
  type TRename,
  type TRowVariant,
} from '@/next/features/sidebar/chat-row';
import { DAY_GROUP, sectionsOf, type TDayGroup } from '@/next/features/sidebar/group';
import MachineCard from '@/next/features/sidebar/machine-card';
import useRailTip, { isRail } from '@/next/features/sidebar/use-rail-tip';
import {
  SIDEBAR_VIEW,
  type IChatActions,
  type IMachineCard,
  type IMachineChoice,
  type IMoreItem,
  type ISidebarChat,
  type ISidebarPerson,
  type ISidebarProject,
  type TSidebarView,
} from '@/next/features/sidebar/types';

const DAY_LABEL: Record<TDayGroup, string> = {
  [DAY_GROUP.today]: t('next.sidebar.today'),
  [DAY_GROUP.yesterday]: t('next.sidebar.yesterday'),
  [DAY_GROUP.week]: t('next.sidebar.week'),
  [DAY_GROUP.older]: t('next.sidebar.older'),
};

/** Rows of the list skeleton under each of its three group labels. */
const SKELETON_GROUPS = [2, 3, 5] as const;

/** A switch of the machine is pending under this key, a chat's action under the chat's id. */
const MACHINE_KEY = 'machine';

const ListSkeleton = () => (
  <div className="hx-sbsk" role="status" aria-label={t('next.sidebar.loading')}>
    {SKELETON_GROUPS.map((rows, group) => (
      <div key={group} className="hx-sbsk__group">
        <span className="hx-sk hx-sbsk__label" />
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} className="hx-sk hx-sbsk__row" />
        ))}
      </div>
    ))}
  </div>
);

const renameOf = (renaming: { id: string; saving: boolean } | null, id: string): TRename => {
  if (renaming?.id !== id) return RENAME.off;
  return renaming.saving ? RENAME.saving : RENAME.editing;
};

export const THEME = { light: 'light', dark: 'dark' } as const;
export type TTheme = (typeof THEME)[keyof typeof THEME];

export interface ISidebarProps {
  /** The product's name at the top (RUNTIME_APP_NAME). */
  brand: string;
  /** null while the list loads (a skeleton after 150 ms); [] is an empty list. */
  chats: readonly ISidebarChat[] | null;
  projects: readonly ISidebarProject[] | null;
  /** The list did not load; with chats === null the sidebar says so and offers to try again. */
  loadError: string | null;
  onRetryLoad?: () => void | Promise<unknown>;
  currentId: string | null;
  view: TSidebarView;
  /** The clock of the day groups; the owner moves it on (a minute is enough). */
  now: number;
  person: ISidebarPerson;
  machine: IMachineCard | null;
  otherMachines: readonly IMachineChoice[];
  /** Something in the notification centre is unread. */
  unread: boolean;
  notificationsOpen: boolean;
  searchOpen: boolean;
  more: readonly IMoreItem[];
  /** The profile's menu (settings, the way back to the current interface). */
  profile: readonly IMoreItem[];
  theme: TTheme;
  actions: IChatActions;
  onOpen: (id: string) => void;
  onNewChat: () => void;
  onSearch: () => void;
  onDesignly?: () => void;
  onNotifications: (anchor: HTMLElement) => void;
  onToggleTheme: () => void;
  onToggleRail: () => void;
  onCloseDrawer: () => void;
  onPickMachine?: (id: string) => Promise<void>;
  onManageMachines?: () => void;
  /** What the folded rail lists in place of the projects (the live chats); shown only on the rail. */
  rail?: ReactNode;
  ref?: Ref<HTMLElement>;
}

interface INavItemProps {
  icon: string;
  label: string;
  current?: boolean;
  dot?: boolean;
  expanded?: boolean;
  /** The place in the entrance cascade of the nav. */
  index: number;
  onClick: (anchor: HTMLElement) => void;
  children?: ReactNode;
}

const NavItem = ({ icon, label, current, dot, expanded, index, onClick, children }: INavItemProps) => (
  <div
    className="hx-nav__group hx-enter"
    data-enter="up"
    data-eb="220"
    data-i={index}
    aria-expanded={children ? expanded : undefined}
  >
    <button
      type="button"
      className="hx-nav__item"
      aria-current={current ? 'page' : undefined}
      aria-expanded={children ? expanded : undefined}
      data-tip={label}
      onClick={(event) => onClick(event.currentTarget)}
    >
      <span className="hx-nav__ic">
        <Icon name={icon} />
        {dot && <span className="hx-nav__dot" />}
      </span>
      <span className="hx-nav__label">{label}</span>
      {children && <Icon name="chevron-right" size="sm" className="hx-nav__chev" />}
    </button>
    {children && (
      <div className="hx-nav__kids" inert={!expanded}>
        <div>{children}</div>
      </div>
    )}
  </div>
);

const ProfileButton = ({
  person,
  items,
  current,
}: {
  person: ISidebarPerson;
  items: readonly IMoreItem[];
  /** Settings is on screen. */
  current: boolean;
}) => {
  const container = usePortalContainer();
  const button = (
    <button
      type="button"
      className="hx-user__open"
      data-tip={person.name}
      aria-current={current ? 'page' : undefined}
    >
      <span className="hx-avatar" aria-hidden="true">
        {person.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="hx-user__text">
        <span className="hx-user__name">{person.name}</span>
        <span className="hx-user__meta">{person.meta}</span>
      </span>
    </button>
  );
  if (items.length === 0) return button;
  return (
    <Menu.Root>
      <Menu.Trigger render={button} />
      <Menu.Portal container={container}>
        <Menu.Positioner
          className="hx-cmenu-pos"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
        >
          <Menu.Popup className="hx-cmenu" aria-label={t('next.sidebar.profile')}>
            {items.map((item) => (
              <Menu.Item key={item.id} className="hx-cmenu__item" onClick={item.onSelect}>
                <Icon name={item.icon} size="sm" />
                <span className="hx-cmenu__txt">{item.label}</span>
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
};

/**
 * The left column: actions (new chat, search, Designly, notifications, more), the pinned chats, projects with their
 * chats and the rest by day, and the person with their machine at the bottom. Data comes in through the props only;
 * every change goes out through `actions` and the row waits for the server's answer.
 */
const Sidebar = ({
  brand,
  chats,
  projects,
  loadError,
  onRetryLoad,
  currentId,
  view,
  now,
  person,
  machine,
  otherMachines,
  unread,
  notificationsOpen,
  searchOpen,
  more,
  profile,
  theme,
  actions,
  onOpen,
  onNewChat,
  onSearch,
  onDesignly,
  onNotifications,
  onToggleTheme,
  onToggleRail,
  onCloseDrawer,
  onPickMachine,
  onManageMachines,
  rail,
  ref,
}: ISidebarProps) => {
  const { pending, run } = usePendingList();
  const [renaming, setRenaming] = useState<{ id: string; saving: boolean } | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [projectChoice, setProjectChoice] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [foldedDays, setFoldedDays] = useState<ReadonlySet<TDayGroup>>(new Set());
  // Ids the list has drawn; one that comes in later is fresh and slides in. null until the first list.
  const [known, setKnown] = useState<ReadonlySet<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [pickedMachine, setPickedMachine] = useState<string | null>(null);
  const railTip = useRailTip();
  const loading = chats === null && loadError === null;
  const showSkeleton = useDelayedFlag(loading);

  if (chats !== null && (known === null || chats.some((chat) => !known.has(chat.id)))) {
    const ids = new Set(chats.map((chat) => chat.id));
    if (known !== null) setFresh(new Set([...ids].filter((id) => !known.has(id))));
    setKnown(new Set([...(known ?? []), ...ids]));
  }

  const sections = useMemo(
    () => (chats === null ? null : sectionsOf(chats, projects ?? [], now)),
    [chats, projects, now],
  );

  const renameEnd = (chat: ISidebarChat, title: string | null) => {
    const rename = actions.onRename;
    if (title === null || !rename) {
      setRenaming(null);
      return;
    }
    setRenaming({ id: chat.id, saving: true });
    void run(chat.id, t('next.sidebar.renameFailed'), () => rename(chat.id, title)).finally(() =>
      setRenaming((current) => (current?.id === chat.id ? null : current)),
    );
  };

  // The rows get one handlers object for the life of the list (they are memoized); it reads the latest props here.
  const latest = useRef({ actions, run, onOpen, renameEnd });
  useLayoutEffect(() => {
    latest.current = { actions, run, onOpen, renameEnd };
  });
  const { onCopyLink, onTerminal } = actions;
  const hasCopyLink = onCopyLink !== undefined;
  const hasTerminal = onTerminal !== undefined;
  const handlers = useMemo<IRowHandlers>(() => {
    const act = (id: string, failure: string, action: (now: IChatActions) => Promise<unknown> | undefined) =>
      void latest.current.run(id, failure, () => action(latest.current.actions) ?? Promise.resolve());
    return {
      open: (id) => latest.current.onOpen(id),
      renameStart: (id) => setRenaming({ id, saving: false }),
      renameEnd: (chat, title) => latest.current.renameEnd(chat, title),
      pin: (chat) =>
        act(chat.id, chat.pinned ? t('next.sidebar.unpinFailed') : t('next.sidebar.pinFailed'), (now) =>
          now.onPin?.(chat.id, !chat.pinned),
        ),
      move: (id, projectId) => act(id, t('next.sidebar.moveFailed'), (now) => now.onMove?.(id, projectId)),
      remove: (id) => act(id, t('next.sidebar.deleteFailed'), (now) => now.onDelete?.(id)),
      copyLink: hasCopyLink
        ? (id) => act(id, t('next.sidebar.copyFailed'), (now) => now.onCopyLink?.(id))
        : undefined,
      terminal: hasTerminal ? (id) => latest.current.actions.onTerminal?.(id) : undefined,
    };
  }, [hasCopyLink, hasTerminal]);

  const renderRow = (chat: ISidebarChat, variant: TRowVariant, enter?: IRowEnter) => (
    <ChatRow
      key={chat.id}
      enter={enter}
      chat={chat}
      variant={variant}
      current={chat.id === currentId}
      pending={pending.get(chat.id)}
      fresh={fresh.has(chat.id)}
      rename={renameOf(renaming, chat.id)}
      projects={projects}
      actions={actions}
      handlers={handlers}
    />
  );

  const projectOpen = (id: string, chatsOfProject: readonly ISidebarChat[]) =>
    projectChoice.get(id) ?? chatsOfProject.some((chat) => chat.id === currentId);

  const toggleProject = (id: string, open: boolean) =>
    setProjectChoice((current) => new Map(current).set(id, !open));

  const toggleDay = (group: TDayGroup) =>
    setFoldedDays((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  const empty =
    sections !== null &&
    sections.pinned.length === 0 &&
    sections.projects.length === 0 &&
    sections.days.length === 0;

  const switching = pending.get(MACHINE_KEY);
  // Day groups share one cascade, a label and its chats in a row, as the design staggers them.
  let cascade = 0;

  return (
    <aside
      className="hx-sidebar hx-enter"
      data-enter="left"
      data-ed="640"
      aria-label={t('next.sidebar.label')}
      ref={ref}
      {...railTip.handlers}
    >
      <div className="hx-brand hx-enter" data-enter="up" data-eb="160">
        <span className="hx-brand__mark">
          <Logo className="hx-orb" />
          <button
            type="button"
            className="hx-brand__open"
            aria-label={t('next.sidebar.expand')}
            data-tip={t('next.sidebar.expand')}
            data-kbd="⌘B"
            onClick={onToggleRail}
          >
            <Icon name="panel-left" />
          </button>
        </span>
        <span className="hx-brand__name">{brand}</span>
        <span className="hx-spacer" />
        <button
          type="button"
          className="hx-btn hx-tipped hx-brand__close"
          data-variant="ghost"
          data-size="sm"
          data-shape="icon"
          aria-label={t('next.sidebar.collapse')}
          onClick={onToggleRail}
        >
          <Icon name="panel-left" />
          <span className="hx-tip" data-pos="below" data-align="end">
            {t('next.sidebar.collapse')}
            <kbd>⌘B</kbd>
          </span>
        </button>
        <button
          type="button"
          className="hx-btn hx-brand__drawer"
          data-variant="ghost"
          data-size="sm"
          data-shape="icon"
          aria-label={t('next.sidebar.closeMenu')}
          onClick={onCloseDrawer}
        >
          <Icon name="x" />
        </button>
      </div>

      <nav className="hx-nav" aria-label={t('next.sidebar.actions')}>
        <NavItem
          icon="square-pen"
          label={t('next.sidebar.newChat')}
          current={false}
          index={0}
          onClick={onNewChat}
        />
        <NavItem
          icon="search"
          label={t('next.sidebar.search')}
          current={searchOpen}
          index={1}
          onClick={onSearch}
        />
        {onDesignly && (
          <NavItem
            icon="palette"
            label="Designly"
            current={view === SIDEBAR_VIEW.designly}
            index={2}
            onClick={onDesignly}
          />
        )}
        <NavItem
          icon="bell"
          label={t('next.sidebar.notifications')}
          current={notificationsOpen}
          dot={unread}
          index={3}
          onClick={onNotifications}
        />
        {more.length > 0 && (
          <NavItem
            icon="layout-grid"
            label={t('next.sidebar.more')}
            expanded={moreOpen}
            index={4}
            onClick={(anchor) => {
              if (isRail(anchor)) onToggleRail();
              setMoreOpen((current) => !current);
            }}
          >
            {more.map((item) => (
              <button
                key={item.id}
                type="button"
                className="hx-nav__kid"
                aria-current={item.current ? 'page' : undefined}
                onClick={item.onSelect}
              >
                <Icon name={item.icon} size="sm" className="hx-nav__kid-icon" />
                <span className="hx-item__title">{item.label}</span>
              </button>
            ))}
          </NavItem>
        )}
      </nav>

      <div className="hx-sidebar__list">
        {rail}
        {showSkeleton && <ListSkeleton />}
        {chats === null && loadError !== null && onRetryLoad && (
          <div className="hx-snote">
            <LoadFailed
              size={LOAD_FAILED_SIZE.inline}
              title={t('next.load.chats')}
              reason={loadError}
              onRetry={onRetryLoad}
            />
          </div>
        )}
        {empty && <p className="hx-snote">{t('next.sidebar.empty')}</p>}

        {sections && sections.pinned.length > 0 && (
          <section aria-label={t('next.sidebar.pinned')}>
            <div className="hx-group__label hx-group__label--static hx-enter" data-enter="up" data-eb="420">
              {t('next.sidebar.pinned')}
            </div>
            {sections.pinned.map((chat, i) => renderRow(chat, ROW_VARIANT.pinned, { base: '440', index: i }))}
          </section>
        )}

        {sections && (sections.projects.length > 0 || actions.onNewProject) && (
          <section aria-label={t('next.sidebar.projects')} data-empty={sections.projects.length === 0}>
            <div className="hx-group__label hx-group__label--static hx-enter" data-enter="up" data-eb="480">
              {t('next.sidebar.projects')}
              <span className="hx-spacer" />
              {actions.onNewProject && (
                <button
                  type="button"
                  className="hx-nav__add"
                  aria-label={t('next.sidebar.newProject')}
                  title={t('next.sidebar.newProject')}
                  onClick={actions.onNewProject}
                >
                  <Icon name="plus" size="sm" />
                </button>
              )}
            </div>
            {sections.projects.map(({ project, chats: inProject }, i) => {
              const open = projectOpen(project.id, inProject);
              return (
                <div
                  key={project.id}
                  className="hx-nav__group hx-enter"
                  data-enter="up"
                  data-eb="520"
                  data-i={Math.min(i, 24)}
                  aria-expanded={open}
                >
                  <button
                    type="button"
                    className="hx-item hx-project"
                    aria-expanded={open}
                    data-tip={project.name}
                    onClick={() => toggleProject(project.id, open)}
                  >
                    <span className="hx-project__mark" aria-hidden="true">
                      <Icon name={open ? 'folder-open' : 'folder'} className="hx-project__icon" />
                      <span className="hx-mono">{project.name.slice(0, 1).toUpperCase()}</span>
                    </span>
                    <span className="hx-item__title">{project.name}</span>
                    <Icon name="chevron-right" size="sm" className="hx-nav__chev" />
                  </button>
                  <div className="hx-nav__kids" inert={!open}>
                    <div>
                      {inProject.map((chat) => renderRow(chat, ROW_VARIANT.kid))}
                      {inProject.length === 0 && <p className="hx-snote">{t('next.sidebar.projectEmpty')}</p>}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {sections?.days.map(({ group, chats: ofDay }) => {
          const open = !foldedDays.has(group);
          const head = cascade;
          cascade += 1 + ofDay.length;
          return (
            <section key={group} className="hx-group" aria-expanded={open} aria-label={DAY_LABEL[group]}>
              <button
                type="button"
                className="hx-group__label hx-enter"
                data-enter="up"
                data-eb="560"
                data-i={Math.min(head, 24)}
                aria-expanded={open}
                onClick={() => toggleDay(group)}
              >
                {DAY_LABEL[group]}
                <Icon name="chevron-down" size="sm" className="hx-group__chev" />
              </button>
              <div className="hx-group__body" inert={!open}>
                <div>
                  {ofDay.map((chat, i) =>
                    renderRow(chat, ROW_VARIANT.item, { base: '560', index: head + 1 + i }),
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <div className="hx-user hx-enter" data-enter="up" data-eb="820" data-health={machine?.health}>
        <ProfileButton person={person} items={profile} current={view === SIDEBAR_VIEW.settings} />
        <MachineCard
          machine={machine}
          others={otherMachines}
          switching={switching && pickedMachine ? { id: pickedMachine, pending: switching } : null}
          onPick={
            onPickMachine
              ? (id) => {
                  setPickedMachine(id);
                  void run(MACHINE_KEY, t('next.sidebar.machineFailed'), () => onPickMachine(id));
                }
              : undefined
          }
          onManage={onManageMachines}
        />
        <button
          type="button"
          className="hx-btn hx-user__theme"
          data-variant="ghost"
          data-size="sm"
          data-shape="icon"
          aria-label={theme === THEME.dark ? t('next.sidebar.themeLight') : t('next.sidebar.themeDark')}
          onClick={onToggleTheme}
        >
          <Icon name={theme === THEME.dark ? 'sun' : 'moon'} />
        </button>
      </div>
      {railTip.tip}
    </aside>
  );
};

export default Sidebar;
