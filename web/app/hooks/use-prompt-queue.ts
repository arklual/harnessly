import { create } from 'zustand';
import { appFetch, scopedAppPath } from '@/lib/app-path';
import type { IQueuedPrompt } from '@/types/server/hl-prompt-queue';

/**
 * The server's prompt queue as the page sees it: every tab's waiting messages, from the status socket. A
 * message added here shows at once with a local id; the server's update that follows replaces the tab's list.
 */
interface IPromptQueueStore {
  queues: Record<string, IQueuedPrompt[]>;
}

const EMPTY: IQueuedPrompt[] = [];

export const usePromptQueueStore = create<IPromptQueueStore>(() => ({ queues: {} }));

export const syncPromptQueues = (queues: Record<string, IQueuedPrompt[]>): void =>
  usePromptQueueStore.setState({ queues });

export const setPromptQueue = (tabId: string, items: IQueuedPrompt[]): void =>
  usePromptQueueStore.setState((state) => {
    const queues = { ...state.queues };
    if (items.length > 0) queues[tabId] = items;
    else delete queues[tabId];
    return { queues };
  });

export const usePromptQueue = (tabId: string | undefined): IQueuedPrompt[] =>
  usePromptQueueStore((state) => (tabId ? (state.queues[tabId] ?? EMPTY) : EMPTY));

type TQueueAction =
  | { action: 'add'; text: string; images: string[]; now?: boolean }
  | { action: 'remove' | 'take' | 'steer'; id: string };

/** What the runtime did with a new message: typed it into the running turn, or kept it for the end of the turn. */
export type TQueueDelivery = 'steered' | 'queued';

export interface IEnqueued {
  item: IQueuedPrompt | null;
  delivery: TQueueDelivery | null;
}

/** The runtime's words for a message that is no longer queued (the agent took it meanwhile), in both of its languages. */
const GONE_FROM_QUEUE = ['The message is no longer in the queue', 'Сообщения уже нет в очереди'];

/** The agent took the message out of the queue before a steer reached it: for ⌘↵ that is a success. */
export const isGoneFromQueue = (error: unknown): boolean =>
  error instanceof Error && GONE_FROM_QUEUE.includes(error.message);

const call = async (
  machineId: string | undefined,
  tabId: string,
  body: TQueueAction,
): Promise<{ item?: IQueuedPrompt; delivery?: TQueueDelivery }> => {
  const response = await appFetch(scopedAppPath('/api/platform/prompt-queue', machineId), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tabId, ...body }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    item?: IQueuedPrompt;
    delivery?: TQueueDelivery;
    error?: string;
  };
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
};

/**
 * Queues a message: it shows above the composer before the server answers. `payload` finishes what takes time — the
 * uploads — and gives what the server stores. Gives the queued item the server made and what became of it: with `now`
 * (⌘↵) the runtime types the message into the running turn when it can, without it the message waits for the turn's end.
 */
export const enqueuePrompt = async (
  machineId: string | undefined,
  tabId: string,
  text: string,
  previews: string[],
  payload: () => Promise<{ text: string; images: string[] }>,
  { now = false }: { now?: boolean } = {},
): Promise<IEnqueued> => {
  const local: IQueuedPrompt = {
    id: `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    images: previews,
    createdAt: Date.now(),
  };
  usePromptQueueStore.setState((state) => ({
    queues: { ...state.queues, [tabId]: [...(state.queues[tabId] ?? []), local] },
  }));
  try {
    const ready = await payload();
    const answer = await call(machineId, tabId, {
      action: 'add',
      text: ready.text,
      images: ready.images,
      ...(now ? { now: true } : {}),
    });
    return { item: answer.item ?? null, delivery: answer.delivery ?? null };
  } finally {
    // The server's update has the real item by now; a failed add leaves nothing behind.
    usePromptQueueStore.setState((state) => {
      const rest = (state.queues[tabId] ?? []).filter((item) => item.id !== local.id);
      const queues = { ...state.queues };
      if (rest.length > 0) queues[tabId] = rest;
      else delete queues[tabId];
      return { queues };
    });
  }
};

export const removeQueuedPrompt = (machineId: string | undefined, tabId: string, id: string) =>
  call(machineId, tabId, { action: 'remove', id });
export const takeQueuedPromptBack = async (
  machineId: string | undefined,
  tabId: string,
  id: string,
): Promise<IQueuedPrompt | null> => (await call(machineId, tabId, { action: 'take', id })).item ?? null;
export const steerQueuedPrompt = (machineId: string | undefined, tabId: string, id: string) =>
  call(machineId, tabId, { action: 'steer', id });
