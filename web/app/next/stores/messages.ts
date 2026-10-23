// Outgoing messages by clientId (MessageStore). A message starts on the page (draft, uploading, submitting); once the
// runtime has it, its state is the runtime's — prompt_state and message_upsert by rev — and the page derives nothing.
// Every state that waits has a term: the runtime's wait for its states, the page's own for submitting.

import { createKeyedStore, sameItems, useAll, useKey } from '@/next/core/store';
import {
  RETRYABLE_REFUSE_CODES,
  type AgentStateKind,
  waitPhase,
  type AttachmentRef,
  type ClientId,
  type ConvId,
  type LocalMessageState,
  type MachineId,
  type Message,
  type MessageKind,
  type MessageMode,
  type MessageState,
  type Ms,
  type RefuseCode,
  type Wait,
} from '@/next/protocol/v2';

export interface MessageView {
  clientId: ClientId;
  machineId: MachineId;
  /** null while conversation.create with this first message has not answered. */
  conversationId: ConvId | null;
  text: string;
  attachments: AttachmentRef[];
  mode: MessageMode;
  kind: MessageKind;
  createdAt: Ms;
  attempts: number;
  state: LocalMessageState;
  /** The runtime's rev of the message; 0: the runtime has not shown it yet. */
  rev: number;
  /** The code behind failed{refused}, for the reason under the bubble. */
  refused: RefuseCode | null;
  /** submitting only: the page's term, by the machine's clock (slowMs, cmdTimeoutMs). */
  wait: Wait | null;
  /** submitting only: why the last try did not get an answer; the outbox sends again when the machine is back. */
  issue: 'timeout' | 'network' | 'http' | null;
}

export const messagesStore = createKeyedStore<ClientId, MessageView>();
/** A conversation's messages in the order they were made. */
export const convMessagesStore = createKeyedStore<ConvId, ClientId[]>();

export const useMessage = (id: ClientId | null) => useKey(messagesStore, id);
export const useConversationMessages = (conv: ConvId | null): ClientId[] =>
  useKey(convMessagesStore, conv ?? null) ?? NONE;
const NONE: ClientId[] = [];

const TERMINAL = new Set<LocalMessageState['k']>(['done', 'cancelled']);
const LOCAL = new Set<LocalMessageState['k']>(['draft', 'uploading', 'submitting']);

export const isTerminal = (s: LocalMessageState): boolean => TERMINAL.has(s.k);
export const isLocalOnly = (m: MessageView): boolean => m.rev === 0;

/** What holds a message back by the agent's state; an idle or ready agent takes it at once. */
const HOLDS = new Set<AgentStateKind>(['working', 'waiting-permission']);

/**
 * The message waits in the composer's queue strip: something holds it — the agent works or shows a menu, the queue is
 * paused, another message is ahead. A message typed into an agent that takes it is going out, and the feed shows it at
 * its end until it is the prompt of its turn: it does not drop into the queue and come back.
 */
export const waitsInQueue = (m: MessageView, agent: AgentStateKind | undefined): boolean => {
  if (m.rev === 0 || m.state.k !== 'queued') return false;
  const { position, reason } = m.state;
  if (position > 1 || reason === 'paused' || reason === 'blocked-menu' || reason === 'blocked-text')
    return true;
  return reason !== 'launching' && reason !== 'resuming' && agent !== undefined && HOLDS.has(agent);
};

/** The messages not yet in a turn and not terminal: the queue strip takes those that wait (waitsInQueue). */
export function usePendingMessages(conv: ConvId | null): MessageView[] {
  return useAll(
    messagesStore,
    (s) =>
      (conv ? (convMessagesStore.get(conv) ?? []) : [])
        .map((id) => s.get(id))
        .filter((m): m is MessageView => !!m && !['in-turn', 'done', 'cancelled'].includes(m.state.k)),
    sameItems,
  );
}

/** The wait of whatever state the message is in, by the machine's clock; null: nothing to wait on (agent-busy). */
export function waitOf(m: MessageView): Wait | null {
  const s = m.state;
  if (s.k === 'submitting') return m.wait;
  if (s.k === 'queued') return s.wait;
  if (s.k === 'typing' || s.k === 'in-input') return s.wait;
  return null;
}

/** normal, slow («дольше обычного») or overdue (offer retry or cancel) at a moment of the machine's clock. */
export function messagePhase(m: MessageView, machineNow: Ms): 'normal' | 'slow' | 'overdue' {
  const w = waitOf(m);
  return w ? waitPhase(w, machineNow) : 'normal';
}

// ---- the page's own transitions; the runtime's states come only through applyServer*

/** Which page-side moves are allowed; the runtime's states are taken as they come, by rev. */
const LOCAL_MOVES: Record<'draft' | 'uploading' | 'submitting', LocalMessageState['k'][]> = {
  draft: ['uploading', 'submitting'],
  uploading: ['submitting', 'failed'],
  submitting: ['submitting', 'failed', 'cancelled'],
};

export function canMoveLocally(from: LocalMessageState, to: LocalMessageState): boolean {
  if (from.k === 'failed') return to.k === 'submitting' || to.k === 'cancelled';
  if (!LOCAL.has(from.k)) return false;
  return LOCAL_MOVES[from.k as keyof typeof LOCAL_MOVES].includes(to.k);
}

export function putLocal(m: MessageView): void {
  messagesStore.set(m.clientId, m);
  if (m.conversationId) addToConversation(m.conversationId, m.clientId);
}

function addToConversation(conv: ConvId, id: ClientId): void {
  convMessagesStore.patch(conv, (list = []) => (list.includes(id) ? list : [...list, id]));
}

/** A page-side move (submitting, failed{refused}, failed{upload-failed}, cancelled of a message the runtime never had). */
export function moveLocally(
  id: ClientId,
  fn: (m: MessageView) => Partial<MessageView> & { state: LocalMessageState },
): boolean {
  const m = messagesStore.get(id);
  if (!m || m.rev > 0) return false;
  const next = fn(m);
  if (!canMoveLocally(m.state, next.state)) return false;
  messagesStore.set(id, { ...m, ...next });
  return true;
}

export function setConversationOf(id: ClientId, conv: ConvId): void {
  messagesStore.patch(id, (m) => (m && m.conversationId !== conv ? { ...m, conversationId: conv } : m));
  addToConversation(conv, id);
}

/** prompt_state: the runtime moved a message; older or equal revs change nothing. */
export function applyPromptState(
  conv: ConvId,
  machine: MachineId,
  id: ClientId,
  state: MessageState,
  rev: number,
): void {
  const m = messagesStore.get(id);
  if (!m) {
    // Sent from another device or before this page: its text comes with message_upsert or the snapshot.
    return;
  }
  // A message is its machine's: another machine's frame with the same clientId moves nothing.
  if (m.machineId !== machine || m.rev >= rev) return;
  messagesStore.set(id, {
    ...m,
    machineId: machine,
    conversationId: conv,
    state,
    rev,
    wait: null,
    issue: null,
    refused: null,
  });
  addToConversation(conv, id);
}

/** message_upsert or a snapshot's messages: the whole record. */
export function applyMessage(machine: MachineId, msg: Message): void {
  const m = messagesStore.get(msg.clientId);
  if (m && (m.machineId !== machine || m.rev >= msg.rev)) return;
  messagesStore.set(msg.clientId, {
    clientId: msg.clientId,
    machineId: machine,
    conversationId: msg.conversationId,
    text: msg.text,
    attachments: msg.attachments,
    mode: msg.mode,
    kind: msg.kind,
    createdAt: msg.createdAt,
    attempts: msg.attempts,
    state: msg.state,
    rev: msg.rev,
    refused: null,
    wait: null,
    issue: null,
  });
  addToConversation(msg.conversationId, msg.clientId);
}

export const isRetryableRefusal = (code: RefuseCode): boolean =>
  (RETRYABLE_REFUSE_CODES as readonly string[]).includes(code);

/** Forgets the messages of a conversation the page let go of, except the ones still on their way. */
export function dropConversationMessages(conv: ConvId): void {
  const ids = convMessagesStore.get(conv) ?? [];
  const keep = ids.filter((id) => {
    const m = messagesStore.get(id);
    const settled = !m || isTerminal(m.state) || m.state.k === 'in-turn';
    if (settled) messagesStore.delete(id);
    return !settled;
  });
  if (keep.length) convMessagesStore.set(conv, keep);
  else convMessagesStore.delete(conv);
}
