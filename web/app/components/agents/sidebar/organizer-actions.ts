import { nanoid } from 'nanoid';
import { toast } from 'sonner';
import { useSyncExternalStore } from 'react';
import { applyOrganizerOps } from '@/hooks/use-hl-organizer';
import {
  nextProjectColor,
  type IOrganizerProject,
  type TConversationRef,
  type TOrganizerOp,
  type TProjectColor,
} from '@/lib/hl-organizer';

/**
 * TCK-2182. Every organizer change the panel, the rail, the palette and the header make. Pessimistic:
 * resolves to true once the server has the change; on failure a toast says what did not happen.
 */
const run = async (ops: TOrganizerOp[], keys: readonly string[], failure: string): Promise<boolean> => {
  const result = await applyOrganizerOps(ops, keys);
  if (!result.ok) toast.error(`${failure}. ${result.error}`);
  return result.ok;
};

export const newProjectId = () => `prj-${nanoid(10)}`;

export const organizerActions = {
  pin: (ref: TConversationRef) => run([{ op: 'pin', ref }], [ref], 'Не удалось закрепить'),
  unpin: (ref: TConversationRef) => run([{ op: 'unpin', ref }], [ref], 'Не удалось открепить'),
  assign: (refs: TConversationRef[], projectId: string | null) =>
    run(
      [{ op: 'assign', refs, projectId }],
      refs,
      projectId ? 'Не удалось перенести в проект' : 'Не удалось убрать из проекта',
    ),
  forget: (refs: TConversationRef[]) => run([{ op: 'forget', refs }], refs, 'Не удалось убрать'),
  /** One request for «Новый проект…» from a row menu: the project and its first conversations arrive together. */
  createProject: (name: string, projects: readonly IOrganizerProject[], refs: TConversationRef[] = []) => {
    const id = newProjectId();
    const ops: TOrganizerOp[] = [{ op: 'project.create', id, name, color: nextProjectColor(projects) }];
    if (refs.length) ops.push({ op: 'assign', refs, projectId: id });
    return run(ops, [id, ...refs], 'Не удалось создать проект');
  },
  renameProject: (id: string, name: string) =>
    run([{ op: 'project.update', id, name }], [id], 'Не удалось переименовать проект'),
  recolorProject: (id: string, color: TProjectColor) =>
    run([{ op: 'project.update', id, color }], [id], 'Не удалось сменить цвет'),
  deleteProject: (id: string) => run([{ op: 'project.delete', id }], [id], 'Не удалось удалить проект'),
  moveProject: (projects: readonly IOrganizerProject[], id: string, delta: -1 | 1) => {
    const ids = projects.map((p) => p.id);
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return Promise.resolve(false);
    [ids[from], ids[to]] = [ids[to], ids[from]];
    return run([{ op: 'project.reorder', ids }], [id], 'Не удалось переставить проект');
  },
  movePin: (pins: readonly TConversationRef[], ref: TConversationRef, delta: -1 | 1) => {
    const from = pins.indexOf(ref);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= pins.length) return Promise.resolve(false);
    return run([{ op: 'pin', ref, index: to }], [ref], 'Не удалось переставить закреп');
  },
} as const;

export const PROJECT_COLOR_LABELS: Record<TProjectColor, string> = {
  blue: 'Синий',
  green: 'Зелёный',
  amber: 'Янтарный',
  rose: 'Розовый',
  purple: 'Фиолетовый',
  teal: 'Бирюзовый',
};

const detectMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
const subscribeNever = () => () => {};

/** `⌘` on Apple devices, `Ctrl+` elsewhere; the server renders `⌘` and the client corrects it after hydration. */
export const useModKey = () =>
  useSyncExternalStore(
    subscribeNever,
    () => (detectMac() ? '⌘' : 'Ctrl+'),
    () => '⌘',
  );
