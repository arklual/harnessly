// The start page's field: the first message creates a conversation on the active machine and opens it (spec §3,
// conversation.create with `first`). The field is busy-free and the words stay in it until the machine has created
// the chat; if it refuses, they are still there and the reason is on screen.
import { uploadSrc } from '@/next/commands/uploads';
import { AttachmentSrc } from '@/next/ui/attachment-thumb';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createConversation, type NewConversation } from '@/next/commands';
import { failureText } from '@/next/bindings/outcome';
import { useAgentLimits } from '@/next/bindings/use-limits';
import { useUploads } from '@/next/bindings/use-uploads';
import { useSlashSource } from '@/next/bindings/slash-source';
import { UI_REQUEST, requestUi } from '@/next/stores/ui-requests';
import type { ISlashActions } from '@/next/features/composer/slash-model';
import { pickerAgents, type IModelChoice } from '@/next/features/composer/agents';
import { readLastChoice, rememberChoice, startChoice } from '@/next/features/composer/start-choice';
import { useAgentSettings } from '@/next/bindings/settings-data';
import Composer from '@/next/features/composer/composer';
import type { Conversation, ConvId, MachineId } from '@/next/protocol/v2';
import { clearDraft, NEW_CHAT } from '@/next/stores/drafts';
import { useDraftField } from '@/next/bindings/use-draft';
import {
  clearMentions,
  MENTION_KIND,
  removeMention,
  useMentions,
  withMentions,
} from '@/next/stores/mentions';
import { limitsOf, useMachine } from '@/next/stores/machines';
import { useVoice } from '@/next/bindings/use-voice';
import { useEnterSends } from '@/next/stores/me';
import { useDefaultCwd } from '@/next/stores/projects';
import { t } from '@/next/i18n';
import { toast } from '@/next/ui/toast';

/** The folder a new conversation starts in: where the machine's latest one works, else the machine's default one. */
export const startFolder = (
  convs: readonly Conversation[] | null,
  machine: MachineId,
  defaultCwd: string | null = null,
): string | null => {
  const latest = (convs ?? [])
    .filter((c) => c.machineId === machine)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  return latest?.cwd ?? defaultCwd;
};

interface IHomeComposerProps {
  machine: MachineId | null;
  conversations: readonly Conversation[] | null;
  /** The project the chat starts in (picked in the sidebar); without one it starts in the usual folder. */
  projectId?: string | null;
  onCreated: (id: ConvId) => void;
}

const HomeComposer = ({ machine, conversations, projectId = null, onCreated }: IHomeComposerProps) => {
  const enterSends = useEnterSends();
  // Arriving with something taken from the Apps screen, the person goes on in the field.
  const field = useRef<HTMLTextAreaElement>(null);
  const { text, files, setText, read } = useDraftField(NEW_CHAT, field);
  const mentions = useMentions(NEW_CHAT);
  const uploads = useUploads(machine, NEW_CHAT, files);
  const voice = useVoice(machine, text, setText, read);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (mentions.length > 0) field.current?.focus();
    // Only on arrival: a chip added or removed later leaves the focus where the person put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const defaultCwd = useDefaultCwd(machine);
  const cwd = machine ? startFolder(conversations, machine, defaultCwd ?? null) : null;
  const machineView = useMachine(machine);
  const agents = pickerAgents(machineView?.machine.agents ?? []);
  const [picked, setPicked] = useState<IModelChoice | null>(null);
  const [last] = useState(readLastChoice);
  // A new chat starts on the person's pick, else the default of the agent's settings file, else the last pick, and
  // only else the agent's first model; a pick of an agent the machine no longer runs gives way the same.
  const ready = agents.filter((a) => a.available);
  const readsSettings = (provider: IModelChoice['provider']) =>
    machine !== null && ready.some((a) => a.provider === provider);
  const claudeSettings = useAgentSettings(machine ?? '', 'claude', readsSettings('claude'));
  const codexSettings = useAgentSettings(machine ?? '', 'codex', readsSettings('codex'));
  const choice = startChoice({
    ready,
    picked,
    last,
    settings: {
      claude: claudeSettings.state.k === 'ready' ? claudeSettings.state.value.options : null,
      codex: codexSettings.state.k === 'ready' ? codexSettings.state.value.options : null,
    },
  });
  const onPick = (next: IModelChoice) => {
    setPicked(next);
    rememberChoice(next);
  };
  const limits = useAgentLimits(machine, choice?.provider ?? null);
  // «/» on the start page: the commands that may start a chat, the model and depth of the pill, the earlier sessions.
  const slashActions = useMemo<ISlashActions>(() => ({ resume: () => requestUi(UI_REQUEST.resume) }), []);
  const slash = useSlashSource({
    machine,
    conv: null,
    provider: choice?.provider ?? null,
    cwd,
    actions: slashActions,
  });

  const onSubmit = useCallback(() => {
    if (creating) return;
    if (!machine || conversations === null) {
      toast(t('next.newChat.connecting'), { tone: 'info' });
      return;
    }
    let where: NewConversation['where'] | null = null;
    if (projectId) where = { projectId };
    else if (cwd) where = { cwd };
    if (!where) {
      toast(t('next.newChat.noFolder'), { tone: 'warning' });
      return;
    }
    if (uploads.uploading) {
      toast(t('next.composer.uploadingWait'), { tone: 'info' });
      return;
    }
    setCreating(true);
    if (choice) rememberChoice(choice);
    const created = createConversation(machine, {
      where,
      provider: choice?.provider ?? 'claude',
      model: choice?.model ? { id: choice.model, effort: choice.effort } : null,
      first: { text: withMentions(mentions, text.trim()), attachments: uploads.ready },
    });
    void created.done.then((st) => {
      if (st.k === 'failed') {
        setCreating(false);
        toast(t('next.newChat.failed'), {
          tone: 'error',
          description: failureText(st.failure),
        });
      }
    });
    void created.conversation.then((id) => {
      if (!id) return;
      clearDraft(NEW_CHAT);
      clearMentions(NEW_CHAT);
      uploads.reset();
      setCreating(false);
      onCreated(id);
    });
  }, [machine, creating, cwd, projectId, text, mentions, uploads, onCreated, choice, conversations]);

  const srcOf = useCallback((item: { id: string }) => (machine ? uploadSrc(machine, item) : null), [machine]);

  return (
    <AttachmentSrc.Provider value={srcOf}>
      <div className="hx-dock" data-creating={creating || undefined}>
        <div className="hx-enter" data-enter="up" data-eb="520" data-ed="700">
          <Composer
            enterSends={enterSends}
            value={text}
            onChange={setText}
            onSubmit={onSubmit}
            mode="new"
            onStop={() => Promise.resolve()}
            picker={choice && { value: choice, agents, locked: false, onChange: onPick }}
            slash={slash}
            quotes={mentions.map((m) => ({
              id: m.id,
              label: m.label,
              remark: false,
              icon: m.kind === MENTION_KIND.mr ? 'git-pull-request' : 'at-sign',
            }))}
            onRemoveQuote={(id) => removeMention(NEW_CHAT, id)}
            inputRef={field}
            attachments={uploads.attachments}
            onFiles={uploads.onFiles}
            onRemoveAttachment={uploads.onRemove}
            onRetryAttachment={uploads.onRetry}
            {...voice}
            limits={limits}
            maxText={machine ? limitsOf(machine).maxText : 0}
          />
        </div>
        {creating && (
          <div className="hx-hello__busy" role="status">
            {t('next.newChat.creating')}
          </div>
        )}
      </div>
    </AttachmentSrc.Provider>
  );
};

export default HomeComposer;
