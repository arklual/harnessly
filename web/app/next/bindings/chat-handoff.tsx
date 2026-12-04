// A conversation's forks and handoffs on the stores: the line of where it came from, the links to the chats it names,
// «Ответвить отсюда» under an answer, the handoff a model of another agent starts in the picker, and «Влить обратно»
// of a fork. Each change waits for the machine's answer; the new chat opens when it is there.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { forkConversation, handoffConversation, loadHandoffDraft, mergeConversation } from '@/next/commands';
import { pageText, settled } from '@/next/bindings/outcome';
import {
  agentKey,
  modelName,
  pickerAgentOf,
  pickerAgents,
  type IPickerAgent,
} from '@/next/features/composer/agents';
import { draftRequestOf, type IChatLinks } from '@/next/features/chat/handoff';
import ContinueSheet from '@/next/features/chat/continue-sheet';
import HandoffSheet, {
  SHEET_MODE,
  type TDraftOutcome,
  type TSheetMode,
} from '@/next/features/chat/handoff-sheet';
import type { OriginItem } from '@/next/features/chat/types';
import type {
  AgentModel,
  ConvId,
  Conversation,
  HandoffDraftRequest,
  MachineId,
  Model,
  Provider,
} from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { conversationsStore } from '@/next/stores/conversations';
import { hasFeature, useMachine } from '@/next/stores/machines';
import { UI_REQUEST, useContinueRequest, useUiRequest } from '@/next/stores/ui-requests';
import { t } from '@/next/i18n';
import { toast } from '@/next/ui/toast';

const HANDOFF_MODES = [SHEET_MODE.excerpt, SHEET_MODE.note, SHEET_MODE.history] as const;
const MERGE_MODES = [SHEET_MODE.result] as const;

interface ITarget {
  agent: IPickerAgent;
  model: AgentModel;
}

export interface IChatHandoff {
  origin: OriginItem | null;
  /** The turn a fork branched at, where the line of its origin stands. */
  originTurn: string | null;
  links: IChatLinks;
  onForkTurn?: (turnId: string) => Promise<void>;
  /** For the picker: the other agents a handoff goes to; null where the machine cannot hand off. */
  handoff: {
    agents: readonly IPickerAgent[];
    onPick: (target: IPickerAgent, model: AgentModel) => void;
    onQuickHandoff?: (
      target: IPickerAgent,
      model: AgentModel,
      mode: 'note' | 'history' | 'link',
    ) => Promise<void>;
  } | null;
  sheets: ReactNode;
}

const openChat = (id: string) => goTo({ kind: ROUTE.chat, id });

/**
 * Where a chat this one gives way to (another model, a fork) opens: its own page, or, for a chat inside a design, the
 * design's column, so the person stays on the design (HRN-673).
 */
export const ChatOpener = createContext<(id: string) => void>(openChat);
const isConvId = (id: string): id is ConvId => id.startsWith('tab-');

const draftOf = async (m: MachineId, conv: ConvId, req: HandoffDraftRequest): Promise<TDraftOutcome> => {
  const res = await loadHandoffDraft(m, conv, req);
  return 'ok' in res ? { ok: true, draft: res.value } : { ok: false, reason: pageText(res) };
};

/** A new chat's command settled: the chat opens; a refusal rejects with its reason, for the sheet or the toast. */
const opened = async (
  handle: { conversation: Promise<ConvId | null> } & Parameters<typeof settled>[0],
  open: (id: string) => void,
) => {
  await settled(handle);
  const id = await handle.conversation;
  if (id) open(id);
};

export function useChatHandoff(
  machine: MachineId,
  conv: ConvId,
  record: Conversation | undefined,
): IChatHandoff {
  const open = useContext(ChatOpener);
  const view = useMachine(machine);
  const agents = view?.machine.agents;
  const [target, setTarget] = useState<ITarget | null>(null);
  const [merging, setMerging] = useState(false);
  const [choosing, setChoosing] = useState(false);

  const label = useCallback(
    (provider: Provider, model: Model | null): string | null => {
      if (!model) return null;
      const agent = pickerAgentOf(agents ?? [], provider, model.profile ?? null);
      if (!agent) return model.id;
      // A vendor's model is named with its vendor: «Kimi · K2», the labels of Claude and Codex say whose they are.
      return agent.profile ? `${agent.short} · ${modelName(agent, model.id)}` : modelName(agent, model.id);
    },
    [agents],
  );

  const source = record?.origin;
  const origin = useMemo<OriginItem | null>(
    () =>
      source && record
        ? {
            kind: 'origin',
            key: 'origin',
            at: source.at,
            fork: source.k === 'fork',
            fromId: source.fromId,
            title: source.fromTitle,
            from: label(source.fromProvider, source.fromModel),
            to: label(record.provider, record.model),
          }
        : null,
    [source, record, label],
  );

  const links = useMemo<IChatLinks>(
    () => ({ has: (id) => isConvId(id) && conversationsStore.get(id) !== undefined, open: openChat }),
    [],
  );

  const canFork = record?.provider !== 'antigravity' && hasFeature(machine, 'fork');
  const onForkTurn = useCallback(
    async (turnId: string) => {
      try {
        await opened(forkConversation(machine, conv, turnId), open);
      } catch (failure) {
        toast(t('next.handoff.forkFailed'), {
          tone: 'error',
          description: failure instanceof Error ? failure.message : undefined,
        });
      }
    },
    [machine, conv, open],
  );

  const canHandoff = hasFeature(machine, 'handoff') && record !== undefined;
  // A chat's profile never changes: another group of the picker is a handoff, even on the same CLI.
  const own = record ? agentKey({ provider: record.provider, profile: record.model?.profile }) : null;
  const others = useMemo(
    () => pickerAgents(agents ?? []).filter((a) => a.available && agentKey(a) !== own),
    [agents, own],
  );
  const onQuickHandoff = useCallback(
    async (agent: IPickerAgent, model: AgentModel, mode: 'note' | 'history' | 'link') => {
      const to = {
        provider: agent.provider,
        profile: agent.profile ?? undefined,
        model: { id: model.id, effort: model.defaultEffort },
      };
      if (mode === 'link') {
        await opened(handoffConversation(machine, conv, to, { mode: 'link' }), open);
        return;
      }
      if (mode === 'history') {
        const res = await loadHandoffDraft(machine, conv, { mode: 'history' });
        if (!('ok' in res)) throw new Error(pageText(res));
        if (res.value.mode !== 'history' || !res.value.artifact?.id)
          throw new Error(t('next.newChat.failed'));
        await opened(
          handoffConversation(machine, conv, to, { mode: 'history', artifactId: res.value.artifact.id }),
          open,
        );
        return;
      }
      const noteRes = await loadHandoffDraft(machine, conv, draftRequestOf(SHEET_MODE.note, agent, model.id));
      if ('ok' in noteRes && noteRes.value.mode !== 'history') {
        await opened(
          handoffConversation(machine, conv, to, { mode: 'note', text: noteRes.value.text }),
          open,
        );
        return;
      }
      const exRes = await loadHandoffDraft(machine, conv, { mode: 'excerpt' });
      if (!('ok' in exRes) || exRes.value.mode === 'history') {
        throw new Error('ok' in noteRes ? t('next.newChat.failed') : pageText(noteRes));
      }
      await opened(handoffConversation(machine, conv, to, { mode: 'excerpt', text: exRes.value.text }), open);
    },
    [machine, conv, open],
  );

  const handoff = useMemo(
    () =>
      canHandoff && others.length > 0
        ? {
            agents: others,
            onPick: (agent: IPickerAgent, model: AgentModel) => setTarget({ agent, model }),
            onQuickHandoff,
          }
        : null,
    [canHandoff, others, onQuickHandoff],
  );

  // «Продолжить в другой модели» of the menus: the list of models first, then the sheet of the handoff.
  useContinueRequest(conv, () => {
    if (handoff) setChoosing(true);
  });

  // «Влить обратно» of the header's menu: only a fork has a chat to merge into.
  const parent = source?.k === 'fork' ? source : null;
  useUiRequest(UI_REQUEST.merge, () => {
    if (parent && canFork) setMerging(true);
  });

  const from = record ? label(record.provider, record.model) : null;
  const sheets = (
    <>
      {canHandoff && handoff && (
        <ContinueSheet
          open={choosing}
          onClose={() => setChoosing(false)}
          agents={handoff.agents}
          onPick={(agent, model) => {
            setChoosing(false);
            setTarget({ agent, model });
          }}
          onConnect={() => {
            setChoosing(false);
            goTo({ kind: ROUTE.settings, section: 'models' });
          }}
        />
      )}
      {canHandoff && (
        <HandoffSheet
          open={target !== null}
          onClose={() => setTarget(null)}
          title={t('next.handoff.title', {
            model: target ? `${target.agent.short} · ${target.model.label}` : '',
          })}
          lead={t('next.handoff.lead', { from: from ?? t('next.handoff.thisChat') })}
          modes={HANDOFF_MODES}
          sendLabel={t('next.handoff.send')}
          onDraft={(mode: TSheetMode) =>
            draftOf(machine, conv, target ? draftRequestOf(mode, target.agent, target.model.id) : { mode })
          }
          onSend={async (mode, text, artifactId) => {
            if (!target || mode === SHEET_MODE.result) return;
            const model = { id: target.model.id, effort: target.model.defaultEffort };
            let context: Parameters<typeof handoffConversation>[3];
            if (mode === SHEET_MODE.history) {
              if (!artifactId) return;
              context = { mode, artifactId };
            } else {
              context = { mode, text };
            }
            await opened(
              handoffConversation(
                machine,
                conv,
                { provider: target.agent.provider, profile: target.agent.profile ?? undefined, model },
                context,
              ),
              open,
            );
          }}
        />
      )}
      {parent && (
        <HandoffSheet
          open={merging}
          onClose={() => setMerging(false)}
          title={t('next.handoff.mergeTitle', { title: parent.fromTitle || t('next.shellData.untitled') })}
          lead={t('next.handoff.mergeLead')}
          modes={MERGE_MODES}
          sendLabel={t('next.handoff.mergeSend')}
          onDraft={(mode) => draftOf(machine, conv, { mode })}
          onSend={async (_, text) => {
            await settled(mergeConversation(machine, conv, text));
            toast(t('next.handoff.merged', { title: parent.fromTitle || t('next.shellData.untitled') }), {
              action: { label: t('next.handoff.openParent'), onClick: () => openChat(parent.fromId) },
            });
          }}
        />
      )}
    </>
  );

  return {
    origin,
    originTurn: source?.k === 'fork' ? (source.atTurn ?? null) : null,
    links,
    onForkTurn: canFork ? onForkTurn : undefined,
    handoff,
    sheets,
  };
}
