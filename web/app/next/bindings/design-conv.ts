// The design's chat on the stores (features/designly/design-conv.ts says why it is bound): the binding per design,
// kept in the browser so the design opens on its chat at once; the first message of a design without one, which
// creates exactly one conversation however many times it is pressed; and the message of that create, shown in the
// column from the moment it is sent until the new chat's own feed has it.
import { useEffect } from 'react';
import { createConversation } from '@/next/commands';
import { failureText } from '@/next/bindings/outcome';
import { createKeyedStore, useKey } from '@/next/core/store';
import {
  designKey,
  DESIGN_CONV,
  pickDesignConv,
  type IDesignBinding,
  type TDesignConv,
} from '@/next/features/designly/design-conv';
import type { IModelChoice } from '@/next/features/composer/agents';
import type { AttachmentRef, ClientId, ConvId, MachineId } from '@/next/protocol/v2';
import { useConversationList, useConvsAnswered } from '@/next/stores/conversations';
import { t } from '@/next/i18n';
import { toast } from '@/next/ui/toast';

const STORAGE_KEY = 'hx-next-design-convs';

export const designBindingStore = createKeyedStore<string, IDesignBinding>();

let restored = false;
/** The bindings the browser kept, read once: only the settled ones (a fresh one is this page's own). */
const restore = () => {
  if (restored) return;
  restored = true;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return;
    for (const [k, id] of Object.entries(raw as Record<string, unknown>))
      if (typeof id === 'string' && !designBindingStore.has(k))
        designBindingStore.set(k, { id, fresh: false });
  } catch {
    // Private mode or a broken value: the designs choose their chats again.
  }
};

const keep = () => {
  const all: Record<string, string> = {};
  for (const k of designBindingStore.keys()) {
    const b = designBindingStore.get(k);
    if (b) all[k] = b.id;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Full or blocked storage: the binding lives for this page.
  }
};

export const bindDesignConv = (key: string, binding: IDesignBinding | null): void => {
  restore();
  if (binding) designBindingStore.set(key, binding);
  else designBindingStore.delete(key);
  keep();
};

/** Only for tests: forget everything, the kept bindings included. */
export const resetDesignConvs = (): void => {
  for (const k of [...designBindingStore.keys()]) designBindingStore.delete(k);
  for (const k of [...creatingStore.keys()]) creatingStore.delete(k);
  restored = false;
};

/** A design's first message on its way: the create is asked, its conversation not known yet or its feed not read. */
export interface IDesignCreating {
  clientId: ClientId;
  conv: ConvId | null;
}

export const creatingStore = createKeyedStore<string, IDesignCreating>();

export const useDesignCreating = (key: string | null) => useKey(creatingStore, key);

export interface IDesignFirst {
  machine: MachineId;
  key: string;
  dir: string;
  choice: IModelChoice | null;
  text: string;
  attachments: AttachmentRef[];
  /** The words go back to the field: the machine refused the create. */
  onRefused: (text: string) => void;
}

/**
 * The design's first message: one conversation in the design's folder, bound to the design the moment the machine
 * names it. A second press while it is being made does nothing (null), so a design never gets two chats from one start.
 * The client id of the message, for its bubble.
 */
export const startDesignConv = ({
  machine,
  key,
  dir,
  choice,
  text,
  attachments,
  onRefused,
}: IDesignFirst): ClientId | null => {
  if (creatingStore.has(key)) return null;
  const created = createConversation(machine, {
    where: { cwd: dir },
    provider: choice?.provider ?? 'claude',
    model: choice?.model ? { id: choice.model, effort: choice.effort } : null,
    first: { text, attachments },
  });
  if (!created.firstClientId) return null;
  const clientId = created.firstClientId;
  creatingStore.set(key, { clientId, conv: null });
  void created.done.then((st) => {
    if (st.k !== 'failed') return;
    creatingStore.delete(key);
    onRefused(text);
    toast(t('next.newChat.failed'), { tone: 'error', description: failureText(st.failure) });
  });
  void created.conversation.then((id) => {
    if (!id) return;
    bindDesignConv(key, { id, fresh: true });
    creatingStore.patch(key, (have) => have && { ...have, conv: id });
  });
  return clientId;
};

/** The create is over for the column: the new chat's feed shows its message itself. */
export const settleDesignCreating = (key: string): void => creatingStore.delete(key);

/**
 * The design's chat: the bound one, else the latest of its folder (bound from then on), else none. A bound chat the
 * machine's list has caught up with stops being fresh; one the machine no longer has gives way to the folder's latest.
 */
export const useDesignConv = (machine: MachineId, design: string, dir: string | null): TDesignConv => {
  restore();
  const key = designKey(machine, design);
  const bound = useKey(designBindingStore, key) ?? null;
  const list = useConversationList(machine);
  const answered = useConvsAnswered(machine);
  const making = useKey(creatingStore, key) !== undefined;
  const picked = pickDesignConv({ bound, list, answered, dir, making });
  const id = picked.k === DESIGN_CONV.conv ? picked.id : null;
  const adopt = picked.k === DESIGN_CONV.conv && picked.adopt;
  const listed = id !== null && (list?.some((c) => c.id === id) ?? false);
  const settled = bound !== null && bound.fresh && listed;
  useEffect(() => {
    if (id === null) return;
    if (adopt || settled) bindDesignConv(key, { id, fresh: false });
  }, [key, id, adopt, settled]);
  return picked;
};
