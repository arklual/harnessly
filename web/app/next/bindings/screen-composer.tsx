// The field of a screen's agent (HRN-1362): wherever a person writes to an agent outside a chat — Settings first — the
// field is the chat's own, with everything it has. While the screen's chat runs it is that chat's dock as it is
// (bindings/chat-dock: the queue, «Now», stop, the model, the limits, the voice, the draft). Before there is a chat it
// is the same field as a new chat's: the agent, model and depth are picked in it, files are attached, and the first
// message makes the chat — by the host's `start`, which knows what the screen's chat is — and goes to it after what
// the screen tells its agent (`brief`).
import { useCallback, useRef, useState } from 'react';
import ChatDock, { type IDockExtra } from '@/next/bindings/chat-dock';
import { useAgentLimits } from '@/next/bindings/use-limits';
import { useDraftField } from '@/next/bindings/use-draft';
import { useStartChoice } from '@/next/bindings/use-start-choice';
import { useFieldStash } from '@/next/bindings/use-stash';
import { useTakesMenu } from '@/next/bindings/use-takes';
import { useUploads } from '@/next/bindings/use-uploads';
import { useVoice } from '@/next/bindings/use-voice';
import { sendMessage } from '@/next/commands/messages';
import { uploadSrc } from '@/next/commands/uploads';
import type { IModelChoice } from '@/next/features/composer/agents';
import ScreenField from '@/next/features/composer/one-field';
import DockBar from '@/next/features/composer/dock-bar';
import type { DockNotice } from '@/next/features/composer/types';
import { limitsOwnerOf } from '@/next/features/limits/model';
import { t } from '@/next/i18n';
import type { ConvId, MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { clearDraft, type ScreenDraftKey } from '@/next/stores/drafts';
import { limitsOf } from '@/next/stores/machines';
import { useEnterSends } from '@/next/stores/me';
import { AttachmentSrc } from '@/next/ui/attachment-thumb';
import { toast } from '@/next/ui/toast';

const SIGN_IN = {
  kind: 'signIn',
  onOpen: () => goTo({ kind: ROUTE.settings, section: 'accounts' }),
} as const satisfies DockNotice;

/** What a host's `start` answers: the chat it made, or the words of why there is none. */
export type TScreenChat = { id: ConvId } | { failure: string };

export interface IScreenComposerProps {
  machine: MachineId;
  /** The screen's chat while its agent takes messages; null before there is one, or when it is over. */
  conv: ConvId | null;
  /** The key the field's words and files are kept under while the screen has no chat. */
  draft: ScreenDraftKey;
  placeholder: string;
  /** What the screen tells its agent before the person's first words: where they write from and what it may do. */
  brief: string;
  /** Makes the screen's chat on the picked agent and model; null when the machine offers none. */
  start: (choice: IModelChoice | null) => Promise<TScreenChat>;
  /** The first message is on its way to the chat `start` made. */
  onStarted: (conv: ConvId) => void;
  /** `start` made no chat: the words of why. The field keeps what was typed. */
  onFailed: (failure: string) => void;
  /** The first message was sent and `start` has not answered yet. */
  onStarting: () => void;
}

const noStop = () => Promise.resolve();

/** The field before the screen's chat exists. */
const ScreenStart = ({
  machine,
  draft,
  placeholder,
  brief,
  start,
  onStarted,
  onFailed,
  onStarting,
}: IScreenComposerProps) => {
  const enterSends = useEnterSends();
  const field = useRef<HTMLTextAreaElement>(null);
  const { text, files, refs, setText, read } = useDraftField(draft, field);
  const uploads = useUploads(machine, draft, files);
  const stash = useFieldStash(draft);
  const { notice: voiceNotice, insert, ...voice } = useVoice(machine, text, setText, read, draft);
  const takes = useTakesMenu(insert);
  // A screen's agent answers questions of the screen: the quick, cheap model by default, the person may pick another.
  const { choice, agents, onPick, signIn } = useStartChoice(machine, { cheap: true });
  const limits = useAgentLimits(machine, limitsOwnerOf(choice));
  const [starting, setStarting] = useState(false);

  const onSubmit = useCallback(() => {
    const words = text.trim();
    if (starting || (words === '' && uploads.ready.length === 0)) return;
    if (uploads.uploading) {
      toast(t('next.composer.uploadingWait'), { tone: 'info' });
      return;
    }
    // The bar over the field says what to do: a chat started on a signed-out agent would only wait for it.
    if (signIn) return;
    setStarting(true);
    onStarting();
    const attachments = uploads.ready;
    void start(choice).then((chat) => {
      setStarting(false);
      if ('failure' in chat) {
        onFailed(chat.failure);
        return;
      }
      sendMessage(machine, { conversationId: chat.id, text: `${brief}\n\n${words}`, attachments, refs });
      clearDraft(draft);
      uploads.reset();
      onStarted(chat.id);
    });
  }, [
    text,
    starting,
    uploads,
    signIn,
    choice,
    start,
    machine,
    brief,
    refs,
    draft,
    onStarted,
    onFailed,
    onStarting,
  ]);

  const srcOf = useCallback((item: { id: string }) => uploadSrc(machine, item), [machine]);

  return (
    <AttachmentSrc.Provider value={srcOf}>
      <div className="hx-dock" data-screen data-creating={starting || undefined}>
        <DockBar notice={voiceNotice ?? (signIn ? SIGN_IN : null)} />
        <ScreenField
          enterSends={enterSends}
          value={text}
          onChange={setText}
          onSubmit={onSubmit}
          mode="new"
          placeholder={placeholder}
          onStop={noStop}
          picker={choice && { value: choice, agents, locked: false, onChange: onPick }}
          inputRef={field}
          stash={stash}
          takes={voice.onMic ? takes : null}
          attachments={uploads.attachments}
          onFiles={uploads.onFiles}
          onRemoveAttachment={uploads.onRemove}
          onRetryAttachment={uploads.onRetry}
          {...voice}
          limits={limits}
          maxText={limitsOf(machine).maxText}
        />
      </div>
    </AttachmentSrc.Provider>
  );
};

const keepText = (text: string) => text;
const nothing = () => undefined;

const ScreenComposer = (props: IScreenComposerProps) => {
  const { machine, conv, placeholder } = props;
  if (conv === null) return <ScreenStart {...props} />;
  const extra: IDockExtra = {
    quotes: [],
    onRemoveQuote: nothing,
    wrap: keepText,
    onSent: nothing,
    placeholder,
  };
  return (
    <div className="hx-dock" data-screen>
      <ChatDock conv={conv} machine={machine} extra={extra} />
    </div>
  );
};

export default ScreenComposer;
