// Sinopia's side of the host (HRN-808): Sinopia is a builtin app (internal/apps/builtin/sinopia), and what it asks of
// the host — a message to the chat linked to the document — goes through the SDK in the page's own process, under the
// rights of its manifest, not through the host's modules. This is the one place it is wired to the host's work.
import { sendMessage } from '@/next/commands/messages';
import { BridgeError } from '@/next/features/app-views/bridge';
import { connectBuiltin, type IBuiltinHl } from '@/next/features/app-views/builtin-app';
import type { ConvId, MachineId } from '@/next/protocol/v2';

export const SINOPIA_APP = 'harnessly.sinopia';

export interface ISinopiaWhere {
  machine: MachineId;
  /** The chat linked to the document; null while it has none. */
  conversation: ConvId | null;
}

/** Sinopia's SDK for a document of a machine and the chat linked to it. */
export const connectSinopia = (where: ISinopiaWhere): IBuiltinHl =>
  connectBuiltin(SINOPIA_APP, {
    handlers: {
      chatSend: async (text) => {
        const { machine, conversation } = where;
        if (conversation === null) throw new BridgeError('host_unavailable', 'the document has no chat');
        sendMessage(machine, { conversationId: conversation, text });
      },
    },
  });
