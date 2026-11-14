// The agent of the Settings window (HRN-1270): the island at the bottom of the screen. The field is the chat's own
// (HRN-1362, bindings/screen-composer): what the person writes goes to a chat the window made for it and named to the
// machine (PUT settings-agent), so its agent changes a setting without a card of consent. Over the field the island
// shows that chat's last answer and the changes the journal got in that turn; what the agent asks is asked by the field.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ScreenComposer, { type TScreenChat } from '@/next/bindings/screen-composer';
import { refusalOf, type ISettingChangesHandle } from '@/next/bindings/settings-changes';
import { createConversation, renameConversation } from '@/next/commands';
import { useConversationChannel } from '@/next/core/realtime/hub';
import { launchModel, type IModelChoice } from '@/next/features/composer/agents';
import AgentIsland, {
  ISLAND,
  type IIslandChange,
  type TIslandPhase,
} from '@/next/features/settings/agent-island';
import {
  CHANGE_BY,
  loadSettingsChats,
  nameSettingsChat,
  type ISettingChange,
} from '@/next/features/settings/changes-api';
import { isRefused } from '@/next/features/settings/platform-answer';
import { harnesslyMap } from '@/next/features/settings/agent-map';
import { t } from '@/next/i18n';
import type { Conversation, ConvId, MachineId } from '@/next/protocol/v2';
import { goTo, parseRoute, ROUTE } from '@/next/routes/routes';
import { useConversation } from '@/next/stores/conversations';
import { setDraftText, useDraft, type ScreenDraftKey } from '@/next/stores/drafts';
import { useDefaultCwd } from '@/next/stores/projects';
import { addScreenChat, noteScreenChats } from '@/next/stores/screen-chats';

/** How long the card over the field takes to leave (styles/settings.css, .hx-isle__reply[data-state]). */
const CLOSE_MS = 160;

/** The window's field before it has a chat. */
const DRAFT: ScreenDraftKey = 'screen:settings';

/** The states of a chat whose agent takes the next message as it is. */
const ALIVE: ReadonlySet<Conversation['state']['k']> = new Set([
  'starting',
  'working',
  'waiting-question',
  'waiting-permission',
  'ready',
  'idle',
  'unknown',
]);

/** The states of a chat that was made and never took a word. */
const NEVER_RAN: ReadonlySet<Conversation['state']['k']> = new Set(['launch-failed', 'gone', 'stopped']);

/** The turn of a chat the island has nothing to say of: the one there was when the window opened, or the one whose
 *  card the person closed. */
interface IQuiet {
  conv: ConvId;
  turn: string | null;
}

/** The first message on its way to a chat that is being made, or why no chat was made. */
type TStart = { k: 'starting' } | { k: 'failed'; text: string };

interface ISettingsAgentProps {
  machine: MachineId;
  changes: ISettingChangesHandle;
}

const SettingsAgent = ({ machine, changes }: ISettingsAgentProps) => {
  const defaultCwd = useDefaultCwd(machine);
  // The window's chats of this machine, the newest last; null until read.
  const [chats, setChats] = useState<{ machine: MachineId; list: readonly string[] } | null>(null);
  const [quiet, setQuiet] = useState<IQuiet | null>(null);
  const [start, setStart] = useState<TStart | null>(null);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    void loadSettingsChats(machine).then((res) => {
      if (!('ok' in res) || isRefused(res.value)) return;
      noteScreenChats(machine, res.value);
      if (live) setChats({ machine, list: res.value });
    });
    return () => {
      live = false;
    };
  }, [machine]);
  useEffect(() => () => clearTimeout(closeTimer.current ?? undefined), []);

  const conv = chats?.machine === machine ? ((chats.list.at(-1) ?? null) as ConvId | null) : null;
  const record = useConversation(conv);
  useConversationChannel(conv ? machine : null, conv);

  const journal = changes.journal.k === 'ready' ? changes.journal.changes : null;
  const alive = conv !== null && record !== undefined && ALIVE.has(record.state.k);
  const turn = record?.lastTurn ?? null;

  // A chat found when the window opened: its finished turn is not this visit's answer.
  const known = record !== undefined;
  const settledTurn = turn !== null && turn.status !== 'live' ? turn.id : null;
  // Only when the chat's record first comes: later turns are answers.
  if (conv && known && quiet?.conv !== conv) setQuiet({ conv, turn: settledTurn });

  /** A new chat of the window on the picked agent, named to the machine; the words of why not when it was not made. */
  const startChat = useCallback(
    async (choice: IModelChoice | null): Promise<TScreenChat> => {
      if (choice === null) return { failure: t('next.settings.agentIsle.noAgent') };
      if (!defaultCwd) return { failure: t('next.newChat.noFolder') };
      const id = await createConversation(machine, {
        where: { cwd: defaultCwd },
        provider: choice.provider,
        ...(choice.profile ? { profile: choice.profile } : {}),
        model: choice.model ? launchModel({ ...choice, model: choice.model }) : null,
      }).conversation;
      if (id === null) return { failure: t('next.settings.agentIsle.noChat') };
      // Named before the first word reaches the agent: a chat the machine does not know asks the person's yes.
      // The window's own chat: answered over its field, so the sidebar never lists it (HRN-1362).
      addScreenChat(machine, id);
      const named = await nameSettingsChat(machine, id);
      const refused = refusalOf(named);
      if (refused !== null) return { failure: refused };
      void renameConversation(machine, id, t('next.settings.agentIsle.chatTitle'));
      return { id };
    },
    [defaultCwd, machine],
  );

  const showCard = useCallback(() => {
    clearTimeout(closeTimer.current ?? undefined);
    setClosing(false);
  }, []);
  const onStarting = useCallback(() => {
    showCard();
    setStart({ k: 'starting' });
  }, [showCard]);
  const onFailed = useCallback((text: string) => setStart({ k: 'failed', text }), []);
  const onStarted = useCallback(
    (id: ConvId) => {
      // Its every turn is this visit's.
      setQuiet({ conv: id, turn: null });
      setChats((was) => ({ machine, list: [...(was?.machine === machine ? was.list : []), id] }));
      setStart(null);
    },
    [machine],
  );

  const turnId = turn?.id ?? null;
  const onDismiss = useCallback(() => {
    setClosing(true);
    closeTimer.current = setTimeout(() => {
      setStart(null);
      if (conv) setQuiet({ conv, turn: turnId });
      setClosing(false);
    }, CLOSE_MS);
  }, [conv, turnId]);

  // The turn the island speaks of: the chat's last one, unless it is the quiet one.
  const shown = turn !== null && quiet?.conv === conv && quiet.turn !== turn.id ? turn : null;
  // A card that was leaving when the next turn began stays for that turn.
  const shownId = shown?.id ?? null;
  const [cardOf, setCardOf] = useState<string | null>(null);
  if (shownId !== cardOf) {
    setCardOf(shownId);
    if (shownId !== null && closing) setClosing(false);
  }

  // What the journal got in that turn, an agent's and still the setting's newest (not taken back).
  const since = shown?.startedAt ?? null;
  const made = useMemo((): IIslandChange[] => {
    if (since === null || journal === null) return [];
    return journal
      .filter((change: ISettingChange) => change.by === CHANGE_BY.agent && change.at >= since)
      .flatMap((change) => {
        const mark = changes.marks[change.key];
        return mark
          ? [
              {
                id: change.id,
                title: change.title,
                was: change.oldLabel,
                now: change.newLabel,
                busy: mark.busy,
                onUndo: mark.onUndo,
              },
            ]
          : [];
      });
  }, [since, journal, changes.marks]);

  let phase: TIslandPhase = ISLAND.idle;
  let text = '';
  if (start?.k === 'failed') {
    phase = ISLAND.failed;
    text = start.text;
  } else if (start?.k === 'starting') {
    phase = ISLAND.thinking;
  } else if (shown !== null && shown.status === 'live') {
    // What the agent asks meanwhile is over the field, as in a chat.
    phase = record?.state.k === 'working' || record?.state.k === 'starting' ? ISLAND.thinking : ISLAND.idle;
  } else if (shown !== null && shown.status === 'done') {
    phase = ISLAND.done;
    text = shown.snippet;
  } else if (shown !== null) {
    phase = ISLAND.failed;
    text = t('next.settings.agentIsle.failed');
  } else if (
    conv !== null &&
    quiet?.conv === conv &&
    quiet.turn === null &&
    record &&
    NEVER_RAN.has(record.state.k)
  ) {
    // The chat this visit made did not start.
    phase = ISLAND.failed;
    text = t('next.settings.agentIsle.noChat');
  }

  const field = alive ? conv : null;
  const typed = useDraft(field ?? DRAFT)?.text ?? '';
  const suggestions = useMemo(
    () =>
      phase === ISLAND.idle && typed === ''
        ? [t('next.settings.agentIsle.suggest1'), t('next.settings.agentIsle.suggest2')]
        : [],
    [phase, typed],
  );

  // What the agent is told first: its job, and the map of the window with each place's address (HRN-1362).
  const brief = useMemo(() => `${t('next.settings.agentIsle.brief')}\n\n${harnesslyMap()}`, []);

  return (
    <AgentIsland
      phase={phase}
      text={text}
      changes={made}
      closing={closing}
      suggestions={suggestions}
      onSuggest={(words) => setDraftText(field ?? DRAFT, words)}
      onDismiss={onDismiss}
      onOpenChat={conv ? () => goTo({ kind: ROUTE.chat, id: conv }) : undefined}
      onGo={(path) => goTo(parseRoute(path))}
      field={
        <ScreenComposer
          machine={machine}
          conv={field}
          draft={DRAFT}
          placeholder={t('next.settings.agentIsle.placeholder')}
          brief={brief}
          start={startChat}
          onStarting={onStarting}
          onStarted={onStarted}
          onFailed={onFailed}
        />
      }
    />
  );
};

export default SettingsAgent;
