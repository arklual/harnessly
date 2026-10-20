import {
  ArrowDown,
  ArrowUp,
  FolderInput,
  MonitorUp,
  FolderMinus,
  FolderPlus,
  Link2,
  Palette,
  PencilLine,
  Pin,
  PinOff,
  Plus,
  Skull,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { TW_MENU_KIND, type TTwMenuEntry } from '@/components/agents/ui';
import ProviderIcon from '@/components/agents/provider-icon';
import ProjectTile from '@/components/agents/sidebar/project-tile';
import { organizerActions, PROJECT_COLOR_LABELS } from '@/components/agents/sidebar/organizer-actions';
import type { TSidebarActions } from '@/components/agents/sidebar/sidebar-context';
import type { TProviderStatus } from '@/components/agents/provider-icon';
import { newConversationOptions, type TNewConversationKind } from '@/lib/hl-new-conversation';
import { ORGANIZER_LIMITS, PROJECT_COLORS, type TConversationRef } from '@/lib/hl-organizer';
import { ROW_STATE, type IProjectModel, type IRowModel } from '@/lib/hl-sidebar-model';
import type { IMachineFeatures } from '@/types/server/hl-machines';
import type { Conversation } from '@/lib/hl-conversations';
import { controlSession } from '@/lib/hl-session-control';
import { copyConversationLink } from '@/lib/hl-conversation-link';

const OFFLINE_REASON = 'Проекты и закрепы сейчас недоступны';

const KILLABLE_AGENTS: Record<string, string> = { claude: 'Claude', codex: 'Codex' };

const killAgent = async (conversation: Conversation, name: string) => {
  try {
    const { killed } = await controlSession<{ killed: number }>(
      'kill',
      conversation.id,
      conversation.machineId,
    );
    if (killed)
      toast.success(`${name} остановлен`, {
        description: 'Следующий промпт поднимет его снова с этой же историей',
      });
    else toast(`${name} уже не запущен`);
  } catch (error) {
    toast.error(`Не удалось остановить ${name}`, {
      description: error instanceof Error ? error.message : undefined,
    });
  }
};

/** «Kill Claude» while the conversation's agent runs: it and everything it started stop, the conversation stays. */
const killItem = (
  conversation: Conversation | null | undefined,
  status: TProviderStatus,
): TTwMenuEntry | null => {
  if (conversation?.kind !== 'agent') return null;
  const name = KILLABLE_AGENTS[conversation.provider];
  if (!name || status === 'idle') return null;
  return {
    kind: TW_MENU_KIND.action,
    id: 'kill',
    label: `Kill ${name}`,
    icon: <Skull />,
    danger: true,
    onSelect: () => void killAgent(conversation, name),
  };
};

/** The agents whose session can write a handoff note (a fork of the session answers; see the side chat). */
const HANDOFF_AGENTS: readonly string[] = ['claude'];

/** «Продолжить на машине ▸»: the other machines of the fleet, for a conversation whose agent can hand the work over. */
const continueItem = (
  conversation: Conversation | null | undefined,
  context: TSidebarActions,
): TTwMenuEntry | null => {
  if (conversation?.kind !== 'agent' || !HANDOFF_AGENTS.includes(conversation.provider)) return null;
  const others = (context.machines ?? []).filter((machine) => machine.id !== conversation.machineId);
  if (!conversation.machineId || others.length === 0) return null;
  return {
    kind: TW_MENU_KIND.submenu,
    id: 'continue-on',
    label: 'Продолжить на машине',
    icon: <MonitorUp />,
    items: others.map<TTwMenuEntry>((machine) => ({
      kind: TW_MENU_KIND.action,
      id: `continue-on-${machine.id}`,
      label: machine.name,
      disabled: !machine.available,
      disabledReason: machine.available ? undefined : 'Машина сейчас не отвечает',
      onSelect: () => context.onContinueOn(conversation, machine),
    })),
  };
};

/** «Переместить в проект ▸» and friends for one conversation; the same list serves ⋯, right click and the palette. */
export const conversationMenuItems = (
  ref: TConversationRef,
  context: TSidebarActions,
  status: TProviderStatus,
  row?: IRowModel,
  conversation?: Conversation | null,
): TTwMenuEntry[] => {
  const { organizer } = context;
  const offline = organizer === null;
  const pinned = organizer?.pins.includes(ref) ?? false;
  const projectId = organizer?.assignments[ref] ?? null;
  const gone = row?.state === ROW_STATE.chatMissing || row?.state === ROW_STATE.machineRemoved;
  const pinsFull = !pinned && (organizer?.pins.length ?? 0) >= ORGANIZER_LIMITS.pins;
  const items: TTwMenuEntry[] = [];

  if (gone) {
    items.push({
      kind: TW_MENU_KIND.action,
      id: 'forget',
      label: 'Убрать из панели',
      icon: <X />,
      onSelect: () => void organizerActions.forget([ref]),
    });
    return items;
  }
  items.push({
    kind: TW_MENU_KIND.action,
    id: 'pin',
    label: pinned ? 'Открепить' : 'Закрепить',
    icon: pinned ? <PinOff /> : <Pin />,
    disabled: offline || pinsFull,
    disabledReason: offline
      ? OFFLINE_REASON
      : pinsFull
        ? `Не больше ${ORGANIZER_LIMITS.pins} закреплённых`
        : undefined,
    onSelect: () => void (pinned ? organizerActions.unpin(ref) : organizerActions.pin(ref)),
  });
  if (pinned && organizer) {
    const index = organizer.pins.indexOf(ref);
    if (index > 0)
      items.push({
        kind: TW_MENU_KIND.action,
        id: 'pin-up',
        label: 'Выше в закреплённых',
        icon: <ArrowUp />,
        onSelect: () => void organizerActions.movePin(organizer.pins, ref, -1),
      });
    if (index < organizer.pins.length - 1)
      items.push({
        kind: TW_MENU_KIND.action,
        id: 'pin-down',
        label: 'Ниже в закреплённых',
        icon: <ArrowDown />,
        onSelect: () => void organizerActions.movePin(organizer.pins, ref, 1),
      });
  }
  items.push({
    kind: TW_MENU_KIND.submenu,
    id: 'move',
    label: 'Переместить в проект',
    icon: <FolderInput />,
    disabled: offline,
    disabledReason: offline ? OFFLINE_REASON : undefined,
    items: [
      ...(organizer?.projects ?? []).map<TTwMenuEntry>((project) => ({
        kind: TW_MENU_KIND.radio,
        id: `move-${project.id}`,
        label: project.name,
        icon: <ProjectTile project={project} size="sm" />,
        checked: project.id === projectId,
        onSelect: () => {
          if (project.id !== projectId) void organizerActions.assign([ref], project.id);
        },
      })),
      ...(organizer?.projects.length ? [{ kind: TW_MENU_KIND.separator, id: 'move-sep' } as const] : []),
      {
        kind: TW_MENU_KIND.action,
        id: 'move-new',
        label: 'Новый проект…',
        icon: <FolderPlus />,
        onSelect: () => context.onNewProject([ref]),
      },
    ],
  });
  if (projectId) {
    items.push({
      kind: TW_MENU_KIND.action,
      id: 'unassign',
      label: 'Убрать из проекта',
      icon: <FolderMinus />,
      onSelect: () => void organizerActions.assign([ref], null),
    });
  }
  items.push({
    kind: TW_MENU_KIND.action,
    id: 'copy-link',
    label: 'Скопировать ссылку',
    icon: <Link2 />,
    onSelect: () => void copyConversationLink(ref),
  });
  const onward = continueItem(conversation, context);
  if (onward) items.push(onward);
  const kill = killItem(conversation, status);
  if (kill) items.push({ kind: TW_MENU_KIND.separator, id: 'kill-sep' }, kill);
  return items;
};

const newConversationItems = (
  features: IMachineFeatures | null,
  onCreate: (kind: TNewConversationKind) => void,
  idPrefix: string,
): TTwMenuEntry[] =>
  newConversationOptions(features).map((option) => ({
    kind: TW_MENU_KIND.action,
    id: `${idPrefix}-${option.kind}`,
    label: option.title,
    hint: option.hint,
    icon: <ProviderIcon provider={option.kind} size="sm" />,
    onSelect: () => onCreate(option.kind),
  }));

export const newConversationMenuItems = (context: TSidebarActions, projectId?: string): TTwMenuEntry[] =>
  newConversationItems(
    context.features,
    (kind) => context.onCreate(kind, projectId),
    projectId ? `new-${projectId}` : 'new',
  );

export const projectMenuItems = (model: IProjectModel, context: TSidebarActions): TTwMenuEntry[] => {
  const { project, staleRefs } = model;
  const projects = context.organizer?.projects ?? [];
  const index = projects.findIndex((p) => p.id === project.id);
  const items: TTwMenuEntry[] = [
    {
      kind: TW_MENU_KIND.submenu,
      id: 'new',
      label: 'Новый диалог в проекте',
      icon: <Plus />,
      items: newConversationMenuItems(context, project.id),
    },
    { kind: TW_MENU_KIND.separator, id: 'sep-1' },
    {
      kind: TW_MENU_KIND.action,
      id: 'rename',
      label: 'Переименовать',
      icon: <PencilLine />,
      onSelect: () => context.onRenameProject(project),
    },
    {
      kind: TW_MENU_KIND.submenu,
      id: 'color',
      label: 'Цвет',
      icon: <Palette />,
      items: PROJECT_COLORS.map((color) => ({
        kind: TW_MENU_KIND.radio,
        id: `color-${color}`,
        label: PROJECT_COLOR_LABELS[color],
        icon: <ProjectTile project={{ ...project, color }} size="sm" />,
        checked: project.color === color,
        onSelect: () => void organizerActions.recolorProject(project.id, color),
      })),
    },
  ];
  if (index > 0)
    items.push({
      kind: TW_MENU_KIND.action,
      id: 'up',
      label: 'Выше',
      icon: <ArrowUp />,
      onSelect: () => void organizerActions.moveProject(projects, project.id, -1),
    });
  if (index >= 0 && index < projects.length - 1)
    items.push({
      kind: TW_MENU_KIND.action,
      id: 'down',
      label: 'Ниже',
      icon: <ArrowDown />,
      onSelect: () => void organizerActions.moveProject(projects, project.id, 1),
    });
  if (staleRefs.length) {
    items.push({
      kind: TW_MENU_KIND.action,
      id: 'forget',
      label: `Убрать закрытые (${staleRefs.length})`,
      icon: <X />,
      onSelect: () => void organizerActions.forget(staleRefs),
    });
  }
  items.push({ kind: TW_MENU_KIND.separator, id: 'sep-2' });
  items.push({
    kind: TW_MENU_KIND.action,
    id: 'delete',
    label: 'Удалить проект',
    icon: <Trash2 />,
    danger: true,
    onSelect: () => context.onDeleteProject(project),
  });
  return items;
};
