// Outgoing messages: send, cancel, retry, promote, and the outbox that sends again what had no answer. A message is
// submitting on the page until the runtime shows it (prompt_state or message_upsert); a lost answer is resent with
// the same clientId — the runtime's opId store makes that safe — when the machine is live again, after F5 too.

import { machineNow } from '@/next/core/clock';
import { uuidv7 } from '@/next/core/ids';
import { batch } from '@/next/core/store';
import { runCommand, type OpHandle } from '@/next/commands/run';
import { connectionStore } from '@/next/stores/connection';
import { limitsOf } from '@/next/stores/machines';
import { conversationsStore } from '@/next/stores/conversations';
import {
  HOLDS,
  isRetryableRefusal,
  messagesStore,
  moveLocally,
  putLocal,
  type MessageView,
} from '@/next/stores/messages';
import type {
  AttachmentRef,
  ClientId,
  ConvId,
  MachineId,
  MessageKind,
  MessageMode,
  PromoteTo,
} from '@/next/protocol/v2';

export interface Outgoing {
  conversationId: ConvId;
  text: string;
  attachments?: AttachmentRef[];
  mode?: MessageMode;
  kind?: MessageKind;
}

const inFlight = new Set<ClientId>();

const submitWait = (m: MachineId) => {
  const now = machineNow(m);
  const limits = limitsOf(m);
  return { slowAt: now + limits.slowMs, deadlineAt: now + limits.cmdTimeoutMs };
};

/** A new message, submitting at once; the runtime's states follow on the socket. */
export function sendMessage(machine: MachineId, out: Outgoing): ClientId {
  const clientId = uuidv7();
  putLocal(newView(machine, clientId, out.conversationId, out));
  void submit(clientId);
  return clientId;
}

export function newView(
  machine: MachineId,
  clientId: ClientId,
  conversationId: ConvId | null,
  out: Omit<Outgoing, 'conversationId'>,
): MessageView {
  const agent = conversationId ? conversationsStore.get(conversationId)?.state.k : undefined;
  return {
    clientId,
    machineId: machine,
    conversationId,
    text: out.text,
    attachments: out.attachments ?? [],
    mode: out.mode ?? 'queue',
    kind: out.kind ?? 'prompt',
    // Written to a busy agent: it stands in the stack over the field from the first moment, not in the feed.
    held: agent !== undefined && HOLDS.has(agent),
    createdAt: machineNow(machine),
    stateAt: machineNow(machine),
    attempts: 0,
    state: { k: 'submitting' },
    rev: 0,
    refused: null,
    wait: submitWait(machine),
    issue: null,
  };
}

/** Sends (or sends again) a message the runtime has not shown yet. */
async function submit(clientId: ClientId): Promise<void> {
  const m = messagesStore.get(clientId);
  if (!m || m.rev > 0 || !m.conversationId || inFlight.has(clientId)) return;
  inFlight.add(clientId);
  try {
    const handle = runCommand(
      m.machineId,
      'send',
      {
        clientId,
        conversationId: m.conversationId,
        text: m.text,
        attachmentIds: m.attachments.map((a) => a.id),
        mode: m.mode,
        kind: m.kind,
      },
      clientId,
    );
    settleSubmit(clientId, await handle.done);
  } finally {
    inFlight.delete(clientId);
  }
}

/** The answer to send (or to conversation.create with this first message) as the message's page state. */
export function settleSubmit(clientId: ClientId, st: Awaited<OpHandle['done']>): void {
  if (st.k === 'done') return;
  const f = st.failure;
  if (f.r === 'refused') {
    moveLocally(clientId, () => ({
      state: { k: 'failed', code: 'refused', retryable: isRetryableRefusal(f.code), at: st.at },
      refused: f.code,
      wait: null,
      issue: null,
    }));
    return;
  }
  // No answer: the runtime may have it. It stays submitting («Отправится, когда вернётся связь»), past its term the
  // page offers retry or cancel, and the outbox sends it again when the machine is live.
  moveLocally(clientId, (m) => ({ state: { k: 'submitting' }, wait: m.wait, issue: f.code }));
}

/** Повторить: the page's own retry before the runtime has the message, the runtime's retry after it failed there. */
export function retryMessage(clientId: ClientId): OpHandle | null {
  const m = messagesStore.get(clientId);
  if (!m) return null;
  if (m.rev === 0) {
    if (m.state.k === 'failed' && !m.state.retryable) return null;
    moveLocally(clientId, (v) => ({
      state: { k: 'submitting' },
      wait: submitWait(v.machineId),
      issue: null,
      refused: null,
      attempts: v.attempts + 1,
    }));
    void submit(clientId);
    return null;
  }
  if (m.state.k !== 'failed' || !m.conversationId) return null;
  return runCommand(m.machineId, 'retry', { conversationId: m.conversationId, clientId });
}

/** Отменить. A message the runtime refused is only the page's; one it may have is cancelled there. */
export function cancelMessage(clientId: ClientId): OpHandle | null {
  const m = messagesStore.get(clientId);
  if (!m || !m.conversationId) return null;
  if (m.rev === 0 && m.state.k === 'failed') {
    moveLocally(clientId, () => ({ state: { k: 'cancelled', by: 'user' }, wait: null, issue: null }));
    return null;
  }
  const handle = runCommand(m.machineId, 'cancel', { conversationId: m.conversationId, clientId });
  void handle.done.then((st) => {
    // The runtime never had it: the page's copy is all there is.
    if (st.k === 'failed' && st.failure.r === 'refused' && st.failure.code === 'not-found') {
      moveLocally(clientId, () => ({ state: { k: 'cancelled', by: 'user' }, wait: null, issue: null }));
    }
  });
  return handle;
}

/** «Сразу»: the queued message goes next (now) or into the running turn (steer). */
export function promoteMessage(clientId: ClientId, to: PromoteTo): OpHandle | null {
  const m = messagesStore.get(clientId);
  if (!m || !m.conversationId || m.rev === 0) return null;
  return runCommand(m.machineId, 'promote', { conversationId: m.conversationId, clientId, to });
}

/** Sends again every message of machine that is submitting without an answer in flight. */
export function flushOutbox(machine: MachineId): void {
  for (const m of [...messagesStore.values()]) {
    if (m.machineId === machine && m.rev === 0 && m.state.k === 'submitting' && !inFlight.has(m.clientId)) {
      batch(() =>
        moveLocally(m.clientId, (v) => ({
          state: { k: 'submitting' },
          wait: submitWait(v.machineId),
          issue: null,
        })),
      );
      void submit(m.clientId);
    }
  }
}

/** Resends a machine's unanswered messages each time its socket becomes live. */
export function startOutbox(): () => void {
  const wasLive = new Map<MachineId, boolean>();
  return connectionStore.subscribeAll((changed) => {
    for (const m of changed) {
      const live = connectionStore.get(m)?.k === 'live';
      if (live && !wasLive.get(m)) flushOutbox(m);
      wasLive.set(m, live);
    }
  });
}

export const isInFlight = (clientId: ClientId): boolean => inFlight.has(clientId);
