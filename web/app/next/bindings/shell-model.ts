// The shell's data on the stores: the sidebar's rows and machine card, the header's chat and its actions. The shell
// components take plain props; this is where the stores become them. Every action is a command that settles with
// words (outcome.ts), so a row is busy until the machine answers and says why when it does not.
import { useCallback, useMemo } from 'react';
import { appBasePath } from '@/platform/config';
import {
  createFavGroup,
  deleteConversation,
  deleteFavGroup,
  moveConversation,
  moveFavGroup,
  pinConversation,
  placeFavorite,
  renameConversation,
  renameFavGroup,
} from '@/next/commands';
import { failureText, settled } from '@/next/bindings/outcome';
import { hub } from '@/next/core/realtime/hub';
import { chatStatusOf, waitsForOf } from '@/next/features/sidebar/status';
import {
  CHAT_STATUS,
  MACHINE_HEALTH,
  MACHINE_TONE,
  type IChatActions,
  type IMachineCard,
  type IMachineChoice,
  type ISidebarChat,
  type ISidebarFavorites,
  type ISidebarProject,
  type TMachineHealth,
} from '@/next/features/sidebar/types';
import { locale, plural, t } from '@/next/i18n';
import { routePath, ROUTE } from '@/next/routes/routes';
import type { Conversation, MachineId, Project } from '@/next/protocol/v2';
import { useConnection } from '@/next/stores/connection';
import { conversationsStore, useConversationList } from '@/next/stores/conversations';
import { useActiveMachine, useMachines, type MachineView } from '@/next/stores/machines';
import { useFavorites } from '@/next/stores/favorites';
import { useProjects } from '@/next/stores/projects';

/** A load above this share of the machine is shown in the warning tone. */
const BUSY_SHARE = 0.85;
const GB = 1024 ** 3;

/** Less free disk than this share (or than LOW_DISK) is shown in the warning tone: builds fail there. */
const LOW_DISK_SHARE = 0.1;
const LOW_DISK = 10 * GB;
const AGENT_NAME = { claude: 'Claude Code', codex: 'Codex' } as const;

/** Gigabytes the way the card reads them: one decimal under ten, whole above. */
const gb = (bytes: number): string => {
  const n = bytes / GB;
  return (n < 10 ? Math.round(n * 10) / 10 : Math.round(n)).toLocaleString(locale());
};

/** A machine without a name of its own is called by the first label of its host, not the whole domain. */
const machineName = (m: { name: string; host: string }): string =>
  m.name && m.name !== m.host ? m.name : m.host.split('.')[0] || m.host;

const baseName = (path: string): string => path.split('/').filter(Boolean).pop() ?? path;

/** The projects the list shows: the machine's projects, and a folder a conversation names a project by that the
 *  machine has not listed, named by the folder. */
export const projectsOf = (
  convs: readonly Conversation[],
  listed: readonly Project[] = [],
): ISidebarProject[] => {
  const byId = new Map<string, ISidebarProject>();
  for (const p of listed) byId.set(p.id, { id: p.id, name: p.name });
  for (const c of convs) {
    if (c.projectId && !byId.has(c.projectId))
      byId.set(c.projectId, { id: c.projectId, name: baseName(c.cwd) });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
};

const healthOf = (view: MachineView, linkDown: boolean): TMachineHealth => {
  if (view.machine.reach === 'unreachable' || linkDown) return MACHINE_HEALTH.bad;
  if (view.machine.reach === 'unknown') return MACHINE_HEALTH.warn;
  return MACHINE_HEALTH.ok;
};

const cardOf = (view: MachineView, linkDown: boolean): IMachineCard => {
  const { machine } = view;
  const health = healthOf(view, linkDown);
  const load = machine.load;
  const away = health === MACHINE_HEALTH.bad;
  const mem = load ? load.memUsed / load.memTotal : 0;
  const diskUsed = load && load.diskTotal > 0 ? 1 - load.diskFree / load.diskTotal : 0;
  const diskLow =
    load !== undefined && load.diskTotal > 0 && (load.diskFree < LOW_DISK || 1 - diskUsed < LOW_DISK_SHARE);
  const apps = machine.agents
    .filter((a) => a.status !== 'missing' && a.version)
    .map((a) => `${AGENT_NAME[a.provider]} ${a.version}`)
    .join(' · ');
  const notes = [
    apps,
    load && load.busyAgents > 0 ? plural(load.busyAgents, 'next.shellData.busyAgents') : '',
  ];
  return {
    id: machine.id,
    name: machineName(machine),
    health,
    issue: away ? { title: t('next.shellData.awayTitle'), text: t('next.shellData.awayText') } : null,
    meters:
      load && !away
        ? [
            {
              id: 'cpu',
              icon: 'cpu',
              label: t('next.shellData.cpu'),
              value: `${Math.round(load.cpu * 100)}%`,
              ratio: load.cpu,
              tone: load.cpu > BUSY_SHARE ? MACHINE_TONE.warn : MACHINE_TONE.normal,
            },
            {
              id: 'mem',
              icon: 'memory-stick',
              label: t('next.shellData.memory'),
              value: t('next.shellData.memoryOf', { used: gb(load.memUsed), total: gb(load.memTotal) }),
              ratio: mem,
              tone: mem > BUSY_SHARE ? MACHINE_TONE.warn : MACHINE_TONE.normal,
            },
            ...(load.diskTotal > 0
              ? [
                  {
                    id: 'disk',
                    icon: 'hard-drive',
                    label: t('next.shellData.disk'),
                    value: t('next.shellData.diskFree', { free: gb(load.diskFree) }),
                    ratio: diskUsed,
                    tone: diskLow ? MACHINE_TONE.warn : MACHINE_TONE.normal,
                  },
                ]
              : []),
          ]
        : null,
    notes: notes.filter(Boolean),
  };
};

/** The word under a machine that cannot be chosen; a machine that is fine says nothing (its host is no help to anyone). */
const noteOf = (view: MachineView): string => {
  if (view.runtime === 'outdated') return t('next.shellData.outdated');
  if (view.machine.reach === 'unreachable') return t('next.shellData.away');
  return '';
};

export const choiceOf = (view: MachineView): IMachineChoice => {
  const off = view.machine.reach === 'unreachable' || view.runtime === 'outdated';
  return {
    id: view.machine.id,
    name: machineName(view.machine),
    health: off ? MACHINE_HEALTH.off : MACHINE_HEALTH.ok,
    note: noteOf(view),
    off,
  };
};

const copyText = async (text: string) => {
  if (!navigator.clipboard) throw new Error(t('next.shellData.noClipboard'));
  await navigator.clipboard.writeText(text);
};

const machineOfChat = (id: string): MachineId => {
  const record = [...conversationsStore.values()].find((c) => c.id === id);
  if (!record) throw new Error(t('next.refuse.not-found'));
  return record.machineId;
};

/** The chat's address in the new interface, for «Скопировать ссылку». */
const chatUrl = (id: string) =>
  `${window.location.origin}${appBasePath()}${routePath({ kind: ROUTE.chat, id })}`;

export interface IShellModel {
  active: MachineId | null;
  chats: readonly ISidebarChat[] | null;
  projects: readonly ISidebarProject[] | null;
  favorites: ISidebarFavorites;
  machine: IMachineCard | null;
  otherMachines: readonly IMachineChoice[];
  actions: IChatActions;
  conversations: readonly Conversation[] | null;
  /** The machine and the connection of the active machine, for banners. */
  linkDown: boolean;
  pickMachine: (id: string) => Promise<void>;
}

export function useShellModel(): IShellModel {
  const active = useActiveMachine();
  const machines = useMachines();
  const convs = useConversationList(active);
  const connection = useConnection(active);
  const linkDown = connection?.k === 'stale' || connection?.k === 'offline';

  const chats = useMemo<readonly ISidebarChat[] | null>(
    () =>
      convs &&
      convs.map((c) => {
        const status = chatStatusOf(c, !linkDown);
        const waitsFor = status === CHAT_STATUS.background ? waitsForOf(c) : null;
        return {
          id: c.id,
          title: c.title || t('next.shellData.untitled'),
          status,
          ...(waitsFor ? { waitsFor } : {}),
          pinned: c.pinned,
          projectId: c.projectId,
          createdAt: c.createdAt,
          lastActivityAt: c.lastActivityAt,
        };
      }),
    [convs, linkDown],
  );
  const favorites = useFavorites(active);
  const listedProjects = useProjects(active);
  const projects = useMemo(() => convs && projectsOf(convs, listedProjects), [convs, listedProjects]);

  const activeView = machines?.find((v) => v.machine.id === active) ?? null;
  const machine = useMemo(() => (activeView ? cardOf(activeView, linkDown) : null), [activeView, linkDown]);
  const otherMachines = useMemo(
    () => (machines ?? []).filter((v) => v.machine.id !== active).map(choiceOf),
    [machines, active],
  );

  const actions = useMemo<IChatActions>(() => {
    const chat = (id: string) => id as Conversation['id'];
    // The groups of the favorites belong to the machine that is open; without one there is nothing to group.
    const groups: IChatActions = active
      ? {
          onPlaceFavorite: (id, groupId, beforeId) =>
            settled(
              placeFavorite(machineOfChat(id), chat(id), groupId, beforeId === null ? null : chat(beforeId)),
            ),
          onCreateGroup: async (name) => {
            const st = await createFavGroup(active, name).done;
            if (st.k === 'failed') throw new Error(failureText(st.failure));
            return st.k === 'done' ? (st.result.id ?? null) : null;
          },
          onRenameGroup: (id, name) => settled(renameFavGroup(active, id, name)),
          onDeleteGroup: (id) => settled(deleteFavGroup(active, id)),
          onMoveGroup: (id, beforeId) => settled(moveFavGroup(active, id, beforeId)),
        }
      : {};
    return {
      ...groups,
      onRename: (id, title) =>
        settled(renameConversation(machineOfChat(id), id as Conversation['id'], title)),
      onPin: (id, pinned) => settled(pinConversation(machineOfChat(id), id as Conversation['id'], pinned)),
      onMove: (id, projectId) =>
        settled(moveConversation(machineOfChat(id), id as Conversation['id'], projectId)),
      onDelete: (id) => settled(deleteConversation(machineOfChat(id), id as Conversation['id'])),
      onCopyLink: (id) => copyText(chatUrl(id)),
    };
  }, [active]);

  const pickMachine = useCallback((id: string) => {
    hub.setActive(id);
    return Promise.resolve();
  }, []);

  return {
    active,
    chats,
    projects,
    favorites,
    machine,
    otherMachines,
    actions,
    conversations: convs,
    linkDown,
    pickMachine,
  };
}
