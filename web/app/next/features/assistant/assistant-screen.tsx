// The voice assistant's screen (/assistant, HRN-1867, docs/voice-assistant.md): its pinned talk as a feed, the bar of
// the chats it runs, and at the bottom a text field with the slot of the voice button.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createConversation, interrupt } from '@/next/commands';
import { startFolder } from '@/next/bindings/home-composer';
import { followChat, setFocus, unfollowChat } from '@/next/features/assistant/api';
import AssistantComposer from '@/next/features/assistant/assistant-composer';
import ChatsBar from '@/next/features/assistant/assistant-chats';
import Feed, { AssistantMark } from '@/next/features/assistant/assistant-feed';
import {
  loadOlderLines,
  sendAssistantText,
  setAssistantMachine,
  useAssistantTalk,
  useLiveLine,
} from '@/next/features/assistant/store';
import { t } from '@/next/i18n';
import type { ConvId, MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { conversationsByActivity } from '@/next/stores/conversations';
import Icon from '@/next/ui/icon';
import '@/next/styles/assistant.css';

interface IScreenProps {
  machine: MachineId;
  onOpenDrawer: () => void;
  /** The voice button of the voice layer; empty by default. */
  voice?: ReactNode;
}

const SUGGESTIONS = [
  { key: 'status', icon: 'message-square', fill: false },
  { key: 'yesterday', icon: 'book-open', fill: false },
  { key: 'focus', icon: 'pin', fill: false },
  { key: 'new', icon: 'plus', fill: true },
];

const AssistantScreen = ({ machine, onOpenDrawer, voice = null }: IScreenProps) => {
  const talk = useAssistantTalk(machine);
  const live = useLiveLine();
  const [busy, setBusy] = useState(false);
  const [fill, setFill] = useState<{ text: string; n: number } | null>(null);

  useEffect(() => {
    setAssistantMachine(machine);
    return () => setAssistantMachine(null);
  }, [machine]);

  const titles = useMemo(() => Object.fromEntries(talk.chats.map((c) => [c.conv, c.title])), [talk.chats]);
  const openChat = (conv: string) => goTo({ kind: ROUTE.chat, id: conv });
  const quiet = (p: Promise<unknown>) => p.catch(() => undefined);

  const newChat = async () => {
    setBusy(true);
    try {
      const folder = startFolder([...conversationsByActivity()], machine) ?? '';
      const handle = createConversation(machine, { where: { cwd: folder }, provider: 'claude', model: null });
      const conv = await handle.conversation;
      if (!conv) return;
      await followChat(machine, conv, t('next.assistant.untitled'));
      await setFocus(machine, conv);
    } catch {
      /* the bar stays as it was; the person can try again */
    } finally {
      setBusy(false);
    }
  };

  const empty = talk.loaded && talk.lines.length === 0 && !live;

  return (
    <div className="hx-asst">
      <header className="hx-asst__bar">
        <button
          type="button"
          className="hx-head-btn hx-asst__menu"
          aria-label={t('next.header.openMenu')}
          onClick={onOpenDrawer}
        >
          <Icon name="menu" />
        </button>
        <Icon name="mic" />
        <h1 className="hx-asst__title">{t('next.assistant.title')}</h1>
      </header>
      <div className="hx-asst__body">
        <ChatsBar
          chats={talk.chats}
          focus={talk.focus}
          busy={busy}
          onOpen={(conv: ConvId) => openChat(conv)}
          onFocus={(conv) => void quiet(setFocus(machine, conv))}
          onStop={(conv) => void quiet(interrupt(machine, conv).done)}
          onLetGo={(conv) => void quiet(unfollowChat(machine, conv))}
          onNew={() => void newChat()}
        />
        {empty ? (
          <div className="hx-asst-empty">
            <AssistantMark large />
            <h2 className="hx-asst-empty__title">{t('next.assistant.greeting')}</h2>
            <p className="hx-asst-empty__hint">{t('next.assistant.hint')}</p>
            <div className="hx-asst-suggest" role="group" aria-label={t('next.assistant.suggestions')}>
              {SUGGESTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className="hx-asst-suggest__btn"
                  onClick={() =>
                    s.fill
                      ? setFill({ text: t('next.assistant.newChatDraft'), n: Date.now() })
                      : void quiet(Promise.resolve(sendAssistantText(t(`next.assistant.suggest.${s.key}`))))
                  }
                >
                  <Icon name={s.icon} size="sm" />
                  {t(`next.assistant.suggest.${s.key}`)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <Feed
            lines={talk.lines}
            live={live}
            titles={titles}
            complete={talk.complete}
            onOpenChat={openChat}
            onNeedOlder={() => void quiet(loadOlderLines(machine))}
          />
        )}
        <AssistantComposer voice={voice} fill={fill} />
      </div>
    </div>
  );
};

export default AssistantScreen;
