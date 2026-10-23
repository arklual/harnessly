// The shell's data on the stores: the sidebar's rows and machine card, the header's chat and its actions. The shell
// components take plain props; this is where the stores become them. Every action is a command that settles with
// words (outcome.ts), so a row is busy until the machine answers and says why when it does not.
import { useCallback, useMemo } from 'react';
import { appBasePath } from '@/platform/config';
import { deleteConversation, moveConversation, pinConversation, renameConversation } from '@/next/commands';
import { settled } from '@/next/bindings/outcome';
import { hub } from '@/next/core/realtime/hub';
import { chatStatusOf } from '@/next/features/sidebar/status';
import {
  MACHINE_HEALTH,
  MACHINE_TONE,
  type IChatActions,
  type IMachineCard,
  type IMachineChoice,
  type ISidebarChat,
  type ISidebarProject,
  type TMachineHealth,
} from '@/next/features/sidebar/types';
import { t } from '@/next/i18n';
import { routePath, ROUTE } from '@/next/routes/routes';
import type { Conversation, MachineId, Project } from '@/next/protocol/v2';
import { useConnection } from '@/next/stores/connection';
import { conversationsStore, useConversationList } from '@/next/stores/conversations';
import { useActiveMachine, useMachines, type MachineView } from '@/next/stores/machines';
import { useProjects } from '@/next/stores/projects';

/** A load above this share of the machine is shown in the warning tone. */
const BUSY_SHARE = 0.85;
const GB = 1024 ** 3;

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
  return {
    id: machine.id,
    name: machine.name || machine.host,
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
              label: t('next.shellData.memory', { total: Math.round(load.memTotal / GB) }),
              value: `${Math.round(mem * 100)}%`,
              ratio: mem,
              tone: mem > BUSY_SHARE ? MACHINE_TONE.warn : MACHINE_TONE.normal,
            },
          ]
        : null,
    notes: machine.name && machine.name !== machine.host ? [machine.host] : [],
  };
};

const choiceOf = (view: MachineView): IMachineChoice => {
  const off = view.machine.reach === 'unreachable' || view.runtime === 'outdated';
  return {
    id: view.machine.id,
    name: view.machine.name || view.machine.host,
    health: off ? MACHINE_HEALTH.off : MACHINE_HEALTH.ok,
    note:
      view.runtime === 'outdated'
        ? t('next.shellData.outdated')
        : off
          ? t('next.shellData.away')
          : view.machine.host,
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
      convs.map((c) => ({
        id: c.id,
        title: c.title || t('next.shellData.untitled'),
        status: chatStatusOf(c, !linkDown),
        pinned: c.pinned,
        projectId: c.projectId,
        lastActivityAt: c.lastActivityAt,
      })),
    [convs, linkDown],
  );
  const listedProjects = useProjects(active);
  const projects = useMemo(() => convs && projectsOf(convs, listedProjects), [convs, listedProjects]);

  const activeView = machines?.find((v) => v.machine.id === active) ?? null;
  const machine = useMemo(() => (activeView ? cardOf(activeView, linkDown) : null), [activeView, linkDown]);
  const otherMachines = useMemo(
    () => (machines ?? []).filter((v) => v.machine.id !== active).map(choiceOf),
    [machines, active],
  );

  const actions = useMemo<IChatActions>(
    () => ({
      onRename: (id, title) =>
        settled(renameConversation(machineOfChat(id), id as Conversation['id'], title)),
      onPin: (id, pinned) => settled(pinConversation(machineOfChat(id), id as Conversation['id'], pinned)),
      onMove: (id, projectId) =>
        settled(moveConversation(machineOfChat(id), id as Conversation['id'], projectId)),
      onDelete: (id) => settled(deleteConversation(machineOfChat(id), id as Conversation['id'])),
      onCopyLink: (id) => copyText(chatUrl(id)),
    }),
    [],
  );

  const pickMachine = useCallback((id: string) => {
    hub.setActive(id);
    return Promise.resolve();
  }, []);

  return {
    active,
    chats,
    projects,
    machine,
    otherMachines,
    actions,
    conversations: convs,
    linkDown,
    pickMachine,
  };
}
