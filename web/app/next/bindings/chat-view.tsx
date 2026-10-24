// One conversation on the stores: its feed over its dock. The feed is never replaced by a skeleton because of the
// connection or a slow machine (spec §12): it is rows from the store at any state of the socket, and the only thing
// that comes of a bad connection is the strip over the field and a live turn that says it waits.
import SelBar from '@/next/features/chat/selbar';
import { addQuote } from '@/next/stores/quotes';
import { useCallback, useMemo, useState } from 'react';
import {
  cancelMessage,
  decidePermission,
  loadEntries,
  loadOlderTurns,
  retryMessage,
  sendMessage,
} from '@/next/commands';
import { deviceId } from '@/next/core/device';
import { pageText, settled } from '@/next/bindings/outcome';
import ChatDock from '@/next/bindings/chat-dock';
import { uploadSrc } from '@/next/commands/uploads';
import { AttachmentSrc } from '@/next/ui/attachment-thumb';
import { useFeedItems } from '@/next/bindings/feed-items';
import Feed from '@/next/features/chat/feed';
import GateCard from '@/next/features/questions/gate-card';
import type { PermissionScope } from '@/next/features/questions/types';
import { useConversationChannel } from '@/next/core/realtime/hub';
import type { ConvId, MachineId, OpenTarget } from '@/next/protocol/v2';
import { useConnection } from '@/next/stores/connection';
import { useFeed, useGates } from '@/next/stores/conversation';
import { useConversation } from '@/next/stores/conversations';
import { useMachine } from '@/next/stores/machines';
import { useWaitingAgents } from '@/next/bindings/waiting';
import { useMe } from '@/next/stores/me';
import type { IRefScope } from '@/next/stores/open-refs';
import { messagesStore } from '@/next/stores/messages';
import { t } from '@/next/i18n';
import { toast } from '@/next/ui/toast';

interface IChatViewProps {
  conv: ConvId;
  machine: MachineId;
  onRetryLoad: () => void;
  /** A file of a turn, in the right pane. */
  onOpenFile?: (path: string) => void;
  /** A task, a merge request or a link of the text, in the right pane: the runtime says which of its tabs shows it. */
  onOpenRef?: (ref: string) => void;
  /** A place the runtime named for a chip (a merge request it found, or one the person chose), in the right pane. */
  onOpenTarget?: (target: OpenTarget) => void;
  /** Brings up the right column, with the background agents the finished answer waits for. */
  onShowBackground: () => void;
}

interface IGateOfProps {
  machine: MachineId;
  conv: ConvId;
  permissionId: string;
}

/** A permission's card in the steps of its turn: the answer it was given stays on it as the person's choice. */
const GateOf = ({ machine, conv, permissionId }: IGateOfProps) => {
  const gates = useGates(conv);
  const [decided, setDecided] = useState<PermissionScope | null>(null);
  const permission = gates?.permissions.find((p) => p.id === permissionId);
  if (!permission) return null;
  return (
    <GateCard
      permission={permission}
      device={deviceId()}
      decided={decided}
      onDecide={async (id, optionId) => {
        await settled(decidePermission(machine, conv, id, optionId));
        const scope = permission.options.find((o) => o.id === optionId)?.scope;
        if (scope) setDecided(scope);
      }}
    />
  );
};

const ChatView = ({
  conv,
  machine,
  onRetryLoad,
  onOpenFile,
  onOpenRef,
  onOpenTarget,
  onShowBackground,
}: IChatViewProps) => {
  useConversationChannel(machine, conv);
  const items = useFeedItems(conv, machine);
  const feed = useFeed(conv);
  const connection = useConnection(machine);
  const machineView = useMachine(machine);
  const record = useConversation(conv);
  const waitingAgents = useWaitingAgents(conv);
  const workingSince = record?.state.k === 'working' ? record.state.since : null;
  const me = useMe();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [openedAt] = useState(() => Date.now());

  const density = me.k === 'ready' ? me.me.settings.density : 'compact';
  const before = feed?.beforeTurnId ?? null;

  const onLoadOlder = useCallback(() => {
    if (!before || loadingOlder) return;
    setLoadingOlder(true);
    void loadOlderTurns(machine, conv, before)
      .then((res) => {
        if (!('ok' in res)) toast(pageText(res), { tone: 'error' });
      })
      .finally(() => setLoadingOlder(false));
  }, [machine, conv, before, loadingOlder]);

  const onLoadSteps = useCallback(
    (turnId: string) => {
      const attempt = (): Promise<boolean> =>
        loadEntries(machine, conv, turnId).then((res) => {
          if (!('ok' in res))
            toast(t('next.feed.stepsFailed'), {
              tone: 'error',
              description: pageText(res),
              action: { label: t('next.pending.retry'), onClick: () => void attempt() },
            });
          return 'ok' in res;
        });
      return attempt();
    },
    [machine, conv],
  );

  /** «Продолжить» and «Повторить» of a turn that ended badly send the person's words again. */
  const resend = useCallback(
    (text: string) => {
      sendMessage(machine, { conversationId: conv, text });
      return Promise.resolve();
    },
    [machine, conv],
  );

  // The feed calls this from a row's render through a stable function, so the card reads its gate itself.
  const renderGate = useCallback(
    (permissionId: string) => (
      <GateOf key={permissionId} machine={machine} conv={conv} permissionId={permissionId} />
    ),
    [machine, conv],
  );

  const turnPrompt = useMemo(() => {
    const byTurn = new Map<string, string>();
    for (const item of items ?? [])
      if (item.kind === 'turn' && item.prompt) byTurn.set(item.key, item.prompt.text);
    return byTurn;
  }, [items]);

  const refScope = useMemo<IRefScope>(() => ({ machine, conv }), [machine, conv]);

  const srcOf = useCallback((item: { id: string }) => uploadSrc(machine, item), [machine]);

  return (
    <AttachmentSrc.Provider value={srcOf}>
      <Feed
        items={items}
        failed={feed?.error === 'not-found'}
        onRetryLoad={onRetryLoad}
        hasOlder={before !== null}
        loadingOlder={loadingOlder}
        onLoadOlder={onLoadOlder}
        density={density}
        offline={connection !== undefined && connection.k !== 'live'}
        enterAfter={feed?.subscribedAt ?? openedAt}
        machineName={machineView?.machine.name ?? machine}
        workingSince={workingSince}
        waiting={waitingAgents > 0 ? { count: waitingAgents, onOpen: onShowBackground } : null}
        onOpenFile={onOpenFile}
        refScope={refScope}
        onOpenTarget={onOpenTarget}
        onOpenRef={(kind, label, href) => {
          if (kind === 'file' && !href) onOpenFile?.(label.replace(/:\d+$/, ''));
          else onOpenRef?.(href ?? label);
        }}
        onLoadSteps={onLoadSteps}
        onContinueTurn={() => resend(t('next.turnEnd.continueText'))}
        onRetryTurn={(turnId) => resend(turnPrompt.get(turnId) ?? t('next.turnEnd.continueText'))}
        onRetryMessage={(clientId) => settled(retryMessage(clientId))}
        onDeleteMessage={(clientId) => {
          const m = messagesStore.get(clientId);
          if (!m) return Promise.resolve();
          return settled(cancelMessage(clientId));
        }}
        renderGate={renderGate}
        dock={<ChatDock conv={conv} />}
      />
      <SelBar onAdd={(text, note) => addQuote(conv, text, note)} />
    </AttachmentSrc.Provider>
  );
};

export default ChatView;
