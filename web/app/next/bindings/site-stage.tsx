// The chat of an open design over the machine: the design's conversation is the latest one in the project's folder
// (the runtime lists those as the design's convs), its turns are the log beside the site, and the island over the site
// says what the agent does now. The first words to a design without a conversation start one in its folder. What the
// island cannot do — answer a question, look at the steps — is on the conversation's own page, one press away.
import { useMemo, useState } from 'react';
import { createConversation, interrupt, sendMessage } from '@/next/commands';
import { failureText } from '@/next/bindings/outcome';
import { useFeedItems } from '@/next/bindings/feed-items';
import { useVoice } from '@/next/bindings/use-voice';
import { hub, useConversationChannel } from '@/next/core/realtime/hub';
import Markdown from '@/next/features/chat/markdown';
import type { FeedItem, Now } from '@/next/features/chat/types';
import {
  firstFloat,
  SentWords,
  SiteChat,
  SiteIsland,
  type ISiteChatProps,
  type ISiteLogRow,
  type TIslandStatus,
  type TSiteMode,
} from '@/next/features/designly/site-chat';
import type { IFloat, TDock, TZone } from '@/next/features/designly/site-drag';
import type { ISiteStage } from '@/next/features/designly/site-view';
import { formatAnnotation, readAnnotated, withAnnotations } from '@/next/features/designly/annotation';
import { itemsOf, NO_EDIT } from '@/next/features/designly/element-style';
import {
  NotePins,
  NotePopover,
  NotesBar,
  NoteStrip,
  type INote,
  type INoteDraft,
  type INotePopoverProps,
} from '@/next/features/designly/site-notes';
import type { Conversation, ConvId, MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { linkReason, useConnection } from '@/next/stores/connection';
import { useConversationList } from '@/next/stores/conversations';
import { useNow } from '@/next/stores/conversation';
import { clearDraft, setDraft, useDraft } from '@/next/stores/drafts';
import { t } from '@/next/i18n';
import { toast } from '@/next/ui/toast';
import { useDeadline } from '@/next/ui/use-deadline';

/** In the project's folder or under it: the runtime's own rule for the design's conversations. */
const inFolder = (cwd: string, dir: string) => cwd.replace(/\/+$/, '') === dir || cwd.startsWith(`${dir}/`);

const userRow = (key: string, message: string): ISiteLogRow => {
  const { text, notes } = readAnnotated(message);
  return { key, who: 'user', body: <SentWords text={text} notes={notes} />, size: message.length };
};

const rowsOf = (items: readonly FeedItem[]): ISiteLogRow[] => {
  const rows: ISiteLogRow[] = [];
  for (const item of items) {
    if (item.kind === 'outgoing') {
      rows.push(userRow(item.key, item.message.text));
      continue;
    }
    if (item.kind === 'switch') continue;
    if (item.prompt) rows.push(userRow(`${item.key}:q`, item.prompt.text));
    if (item.answer)
      rows.push({
        key: `${item.key}:a`,
        who: 'agent',
        body: <Markdown md={item.answer.md} />,
        size: item.answer.md.length,
      });
  }
  return rows;
};

/** The agent's state as the island shows it; `done` is the end of a turn the person saw running. */
const statusOf = (conv: Conversation | null, now: Now | null, sawRun: boolean): TIslandStatus => {
  if (!conv) return null;
  const st = conv.state;
  if (st.k === 'starting') return { k: 'run', text: t('next.site.starting') };
  if (st.k === 'working') return { k: 'run', text: now?.action?.summary ?? t('next.now.working') };
  if (st.k === 'waiting-question' || st.k === 'waiting-permission')
    return { k: 'wait', text: t('next.site.waits') };
  if (st.k === 'launch-failed' || st.k === 'gone') return { k: 'wait', text: t('next.site.agentFailed') };
  if (sawRun && st.k === 'ready') return { k: 'done', text: t('next.site.done') };
  return null;
};

/** The log of a design that has a conversation: its turns. */
const ConvLog = ({
  conv,
  machine,
  ...rest
}: { conv: ConvId; machine: MachineId } & Omit<ISiteChatProps, 'log'>) => {
  const items = useFeedItems(conv, machine);
  const log = useMemo(() => items && rowsOf(items), [items]);
  // A log that does not come says so with a retry; the turns already there stay whatever the link does.
  const wait = useDeadline(items === null);
  const connection = useConnection(machine);
  const failed = wait.expired
    ? {
        reason: linkReason(connection) ?? t('next.load.noAnswer'),
        onRetry: () => {
          hub.reconnectNow(machine);
          wait.restart();
        },
      }
    : null;
  return <SiteChat log={log} failed={failed} {...rest} />;
};

/** The site's `data-run`: a finished turn's status rides above the edits bar. */
const runOf = (status: TIslandStatus): ISiteStage['run'] => {
  if (status?.k === 'run') return 'run';
  if (status?.k === 'done') return 'done';
  return 'idle';
};

/** The card of a note with its own microphone: what is dictated lands in the card's field. */
const NoteCard = ({
  machine,
  ...props
}: { machine: MachineId } & Omit<INotePopoverProps, 'text' | 'onText' | 'mic'>) => {
  const [text, setText] = useState(props.draft.text);
  const voice = useVoice(machine, text, setText);
  const start = voice.onMic;
  const mic = start && {
    recording: voice.recording !== null,
    onToggle: () => {
      if (!voice.recording) start();
      else if (!voice.recording.busy) voice.onFinishRecording();
    },
  };
  return <NotePopover {...props} text={text} onText={setText} mic={mic ?? null} />;
};

let noteSeq = 0;

const CHAT_WIDTH = 372;

interface IStageOptions {
  machine: MachineId;
  /** The project's folder; null while the library loads. */
  dir: string | null;
  title: string;
  /** The page on screen, its path on the library server: its notes are on it. */
  pageUrl: string;
  /** The library server's port; null while the library loads. */
  port: number | null;
  onOpenDrawer: () => void;
}

/** Everything the site view needs to show the chat beside it and the field over it. */
export const useSiteStage = ({
  machine,
  dir,
  title,
  pageUrl,
  port,
  onOpenDrawer,
}: IStageOptions): ISiteStage | undefined => {
  const list = useConversationList(machine);
  const conv = useMemo(
    () => (dir === null ? null : (list?.find((c) => inFolder(c.cwd, dir)) ?? null)),
    [list, dir],
  );
  useConversationChannel(conv ? machine : null, conv?.id ?? null);
  const now = useNow(conv?.id ?? null);

  const [mode, setMode] = useState<TSiteMode>('island');
  const [min, setMin] = useState(true);
  const [float, setFloat] = useState<IFloat | null>(null);
  const [dock, setDock] = useState<TDock>('left');
  const [chatW, setChatW] = useState(CHAT_WIDTH);
  const [sview, setSview] = useState(false);

  // A draft of a design without a conversation is the page's: there is nothing to keep it under yet.
  const draft = useDraft(conv?.id ?? null);
  const [loose, setLoose] = useState('');
  const text = conv ? (draft?.text ?? '') : loose;
  const setText = (value: string) => {
    if (conv) setDraft(conv.id, { text: value, attachments: draft?.attachments ?? [] });
    else setLoose(value);
  };
  const voice = useVoice(machine, text, setText);
  const [creating, setCreating] = useState(false);

  const [notes, setNotes] = useState<INote[]>([]);
  const [noteDraft, setNoteDraft] = useState<INoteDraft | null>(null);
  const [picking, setPicking] = useState(false);
  const [bridged, setBridged] = useState(false);
  // The blocks the page said it no longer has: a look cannot be shown on them.
  const [goneBlocks, setGoneBlocks] = useState<readonly number[]>([]);

  // «Готово» is for a turn the person saw running here, until it is dismissed or the next one starts.
  const [sawRun, setSawRun] = useState(false);
  const running = conv?.state.k === 'working' || conv?.state.k === 'starting';
  if (running && !sawRun) setSawRun(true);

  if (dir === null) return undefined;

  const openChat = conv ? () => goTo({ kind: ROUTE.chat, id: conv.id }) : null;
  const status = statusOf(conv, now, sawRun);

  const canSend = (text.trim() !== '' || notes.length > 0) && !creating && status?.k !== 'run';
  const send = () => {
    if (!canSend) return;
    const words = withAnnotations(
      text.trim(),
      notes.map((note, i) =>
        formatAnnotation({
          n: i + 1,
          picked: note.picked,
          comment: note.text,
          style: note.style,
          url: note.page,
          port: port ?? 0,
        }),
      ),
    );
    setSawRun(false);
    setNotes([]);
    setPicking(false);
    if (conv) {
      sendMessage(machine, { conversationId: conv.id, text: words });
      clearDraft(conv.id);
      return;
    }
    setCreating(true);
    const created = createConversation(machine, {
      where: { cwd: dir },
      provider: 'claude',
      model: null,
      first: { text: words },
    });
    void created.done.then((st) => {
      if (st.k !== 'failed') return;
      setCreating(false);
      toast(t('next.newChat.failed'), { tone: 'error', description: failureText(st.failure) });
    });
    void created.conversation.then((id) => {
      if (!id) return;
      setLoose('');
      setCreating(false);
    });
  };

  const removeNote = (id: string) => setNotes((list) => list.filter((n) => n.id !== id));
  // A note opens in its card again from its pin or from the list.
  const editNote = (id: string) => {
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    setPicking(false);
    setNoteDraft({ picked: note.picked, at: note.at, id, text: note.text, style: note.style });
  };
  const editing = noteDraft?.id === undefined ? -1 : notes.findIndex((n) => n.id === noteDraft.id);
  const noteNumber = editing >= 0 ? editing + 1 : notes.length + 1;

  const startVoice = voice.onMic;
  const onMic =
    startVoice &&
    (() => {
      if (!voice.recording) startVoice();
      else if (!voice.recording.busy) voice.onFinishRecording();
    });
  let placeholder = t('next.site.placeholderChat');
  if (notes.length > 0) placeholder = t('next.notes.placeholderWith');
  else if (mode === 'island') {
    placeholder = bridged ? t('next.site.placeholderIsland') : t('next.site.placeholderIslandPlain');
  }
  const empty = !text.trim() && notes.length === 0;
  const onPick = () => {
    setMin(false);
    setPicking((on) => !on);
  };
  // Where the chat was dragged: it settles there with the field open; a pull of the field down folds it.
  const onZone = (zone: TZone, drop: IFloat | null) => {
    if (zone === 'min') {
      setMin(true);
      return;
    }
    if (zone === 'left' || zone === 'right') setDock(zone);
    if (zone === 'float' && drop) setFloat(drop);
    setMode(zone === 'left' || zone === 'right' ? 'chat' : zone);
    setMin(false);
    setSview(false);
    setPicking(false);
    setNoteDraft(null);
  };
  const chat: Omit<ISiteChatProps, 'log'> = {
    title,
    mode,
    float,
    onFloat: setFloat,
    dock,
    width: chatW,
    onWidth: setChatW,
    onZone,
    onHide: () => {
      setMode('island');
      setMin(empty);
    },
    onOpenDrawer,
    onOpenChat: openChat,
    onOpenSite: () => setSview(true),
  };

  return {
    mode,
    onMode: (next, section) => {
      if (next === mode) return;
      if (next === 'float' && !float) setFloat(firstFloat(section));
      setMode(next);
      setSview(false);
      setMin(next === 'island' && empty);
      setPicking(false);
      setNoteDraft(null);
    },
    min: mode === 'island' && min,
    run: runOf(status),
    // «Правки» pick all the time, but not while a note is being written.
    pick: bridged && noteDraft === null && (mode === 'notes' || picking),
    // The browser bar's «Выделить» and the island's button are one switch; null until the page has its bridge.
    picking: bridged ? picking || mode === 'notes' : null,
    onPick,
    onPicked: (picked, at) => {
      setPicking(false);
      setNoteDraft({ picked, at, text: '', style: NO_EDIT });
    },
    onPickEnd: () => setPicking(false),
    onBridge: setBridged,
    // What the page wears: the look of every note, the card's own edit in place of its note's.
    styles: itemsOf(notes, noteDraft),
    onStyled: setGoneBlocks,
    sview,
    onSview: setSview,
    // A line of the page's tools lands in the field, after what is typed there; the field opens to show it.
    onAttach: (words) => {
      setText(text.trim() === '' ? words : `${text.trimEnd()}\n${words}`);
      setMin(false);
    },
    pins: <NotePins notes={notes} draft={noteDraft} onOpen={editNote} />,
    overlay: (
      <>
        {noteDraft && (
          <NoteCard
            key={`${noteDraft.id ?? noteDraft.picked.selector}@${noteDraft.at.x},${noteDraft.at.y}`}
            machine={machine}
            n={noteNumber}
            draft={noteDraft}
            needsText={mode === 'notes'}
            gone={noteDraft.picked.id !== null && goneBlocks.includes(noteDraft.picked.id)}
            onStyle={(style) => setNoteDraft({ ...noteDraft, style })}
            onOk={(words) => {
              if (noteDraft.id) {
                setNotes((list) =>
                  list.map((n) =>
                    n.id === noteDraft.id ? { ...n, text: words, style: noteDraft.style } : n,
                  ),
                );
              } else {
                setNotes((list) => [
                  ...list,
                  {
                    id: `n${++noteSeq}`,
                    picked: noteDraft.picked,
                    page: pageUrl,
                    text: words,
                    at: noteDraft.at,
                    style: noteDraft.style,
                  },
                ]);
              }
              setNoteDraft(null);
              setMin(false);
            }}
            onCancel={() => setNoteDraft(null)}
            onDelete={() => {
              if (noteDraft.id) removeNote(noteDraft.id);
              setNoteDraft(null);
            }}
          />
        )}
        <NotesBar notes={notes} shown={mode === 'notes' && status?.k !== 'run'} onSend={send} />
      </>
    ),
    float,
    dock,
    chatW,
    chat: conv ? <ConvLog conv={conv.id} machine={machine} {...chat} /> : <SiteChat log={[]} {...chat} />,
    island: (
      <SiteIsland
        value={text}
        onChange={setText}
        onSend={send}
        canSend={canSend}
        placeholder={placeholder}
        sending={creating}
        status={status}
        onStop={() => conv && void interrupt(machine, conv.id)}
        onDismiss={() => setSawRun(false)}
        onOpenChat={openChat}
        min={mode === 'island' && min}
        onMin={setMin}
        mode={mode}
        onZone={onZone}
        recording={voice.recording !== null}
        onMic={onMic}
        pick={bridged ? picking : null}
        onPick={onPick}
        notes={notes.length}
        extra={
          <NoteStrip
            notes={notes}
            onEdit={(id) => {
              setMin(false);
              editNote(id);
            }}
            onRemove={removeNote}
            onClear={() => setNotes([])}
          />
        }
      />
    ),
  };
};
