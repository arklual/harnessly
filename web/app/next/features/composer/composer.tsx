// The field under the feed (the design's .hx-composer): it grows with the text up to 40% of the screen, «+» attaches
// (a sheet on a phone), the pill shows the agent and model, the microphone dictates into the field, and the round
// button sends, or stops the agent while it works. Keys are in keys.ts. On a phone the dock rides over the keyboard.
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type Ref,
} from 'react';
import { KEY_ACTION, keyAction } from '@/next/features/composer/keys';
import ModelPicker, { type IModelPickerProps } from '@/next/features/composer/model-picker';
import PlusMenu, { type TAttachKind } from '@/next/features/composer/plus-menu';
import type {
  ComposerAttachment,
  ComposerContext,
  ComposerMode,
  Recording,
} from '@/next/features/composer/types';
import useKeyboardInset from '@/next/features/composer/use-keyboard-inset';
import { RoundButton } from '@/next/ui/button';
import Icon from '@/next/ui/icon';
import { toast } from '@/next/ui/toast';
import { useMedia } from '@/next/ui/use-media';
import usePending, { isBusy, PENDING } from '@/next/ui/use-pending';
import { t } from '@/next/i18n';
import { elapsed } from '@/next/i18n/format';
import '@/next/styles/ui.css';
import '@/next/styles/composer.css';

export type TSendMode = 'queue' | 'now';

const PLACEHOLDER_KEYS: Record<ComposerMode, string> = {
  new: 'next.composer.placeholderNew',
  idle: 'next.composer.placeholder',
  stopped: 'next.composer.placeholderStopped',
  working: 'next.composer.placeholderWorking',
  answer: 'next.composer.placeholderAnswer',
};

export interface IComposerProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter: send, or into the queue while the agent works; Ctrl+Enter: right now, into its turn. */
  onSubmit: (mode: TSendMode) => void;
  mode: ComposerMode;
  /** Stops the agent; the button waits for the runtime's answer. */
  onStop: () => Promise<unknown>;
  /** The agent, model and depth pill with its popover; null where the machine has no agent to pick. */
  picker: IModelPickerProps | null;
  attachments: ComposerAttachment[];
  onAttach: (kind: TAttachKind) => void;
  /** Files dropped on the field or pasted into it; without it the field takes none. */
  onFiles?: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  contexts?: ComposerContext[];
  onContext?: (id: string) => void;
  recording: Recording | null;
  /** Voice input; without it the microphone is not offered. */
  onMic?: () => void;
  onCancelRecording: () => void;
  onFinishRecording: () => void;
  /** The longest text the runtime takes (Limits.maxText). */
  maxText: number;
  inputRef?: Ref<HTMLTextAreaElement>;
}

const RecordingTime = ({ startedAt }: { startedAt: number }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="hx-recbar__time">{elapsed(now - startedAt)}</span>;
};

const WAVE_BARS = 24;

const Composer = (props: IComposerProps) => {
  const { value, onChange, onSubmit, mode, picker, attachments, recording, maxText } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const touch = useMedia('(pointer: coarse)');
  const stop = usePending<'stop'>();
  const [dropping, setDropping] = useState(false);
  useKeyboardInset(rootRef);
  useImperativeHandle(props.inputRef, () => fieldRef.current as HTMLTextAreaElement, []);

  // The field's height follows its text; CSS caps it at 40% of the screen and scrolls past that.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [value]);

  const { phase: stopPhase, retry: retryStop, reset: resetStop } = stop;
  useEffect(() => {
    if (stopPhase !== PENDING.failed) return;
    toast(t('next.composer.stopFailed'), {
      tone: 'error',
      action: { label: t('next.composer.retry'), onClick: retryStop },
    });
    resetStop();
  }, [stopPhase, retryStop, resetStop]);

  const tooLong = value.length > maxText;
  const failedFile = attachments.some((file) => file.status === 'error');
  const hasContent = value.trim().length > 0 || attachments.some((file) => file.status !== 'error');
  const canSend = hasContent && !tooLong && !failedFile;
  const working = mode === 'working';

  const submit = (sendMode: TSendMode) => {
    if (canSend) onSubmit(sendMode);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const action = keyAction(event.nativeEvent, touch);
    if (action === KEY_ACTION.send) {
      event.preventDefault();
      submit('queue');
    }
    if (action === KEY_ACTION.sendNow) {
      event.preventDefault();
      submit('now');
    }
  };

  const { onFiles } = props;
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!onFiles || !carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDropping(true);
  };
  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    setDropping(false);
    if (!onFiles || !carriesFiles(event)) return;
    event.preventDefault();
    onFiles([...event.dataTransfer.files]);
  };
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...event.clipboardData.files];
    if (!onFiles || files.length === 0) return;
    event.preventDefault();
    onFiles(files);
  };

  return (
    <div
      ref={rootRef}
      className="hx-composer"
      data-rec={recording ? 'true' : undefined}
      data-drop={dropping || undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="hx-composer__layer">
        <div className="hx-composer__row">
          {attachments.map((file) => (
            <span
              key={file.id}
              className="hx-attach"
              data-kind={file.kind}
              data-status={file.status}
              title={file.name}
            >
              <span className="hx-attach__thumb">
                <Icon name={file.kind === 'image' ? 'image' : 'file-text'} size="sm" />
              </span>
              <span className="hx-attach__name">{file.name}</span>
              {file.error && <span className="hx-attach__err">{file.error}</span>}
              <span className="hx-attach__bar" aria-hidden="true" />
              <button
                type="button"
                className="hx-attach__x"
                aria-label={t('next.composer.removeAttachment', { name: file.name })}
                onClick={() => props.onRemoveAttachment(file.id)}
              >
                <Icon name="x" size="sm" />
              </button>
            </span>
          ))}
          <textarea
            ref={fieldRef}
            className="hx-composer__input"
            rows={1}
            value={value}
            placeholder={t(PLACEHOLDER_KEYS[mode])}
            aria-label={t('next.composer.label')}
            aria-invalid={tooLong || undefined}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
        </div>
        {tooLong && (
          <div className="hx-composer__limit" role="alert">
            {t('next.composer.tooLong', { n: value.length, max: maxText })}
          </div>
        )}

        {recording ? (
          <div className="hx-composer__bar hx-recbar">
            <RoundButton
              icon="x"
              label={t('next.composer.cancelRecording')}
              variant="ghost"
              size="sm"
              onClick={props.onCancelRecording}
            />
            <span className="hx-recbar__live">
              <span className="hx-recbar__dot" />
              {recording.busy ? (
                <span className="hx-recbar__time">{t('next.voice.recognizing')}</span>
              ) : (
                <RecordingTime startedAt={recording.startedAt} />
              )}
            </span>
            <span className="hx-wave" aria-hidden="true">
              {Array.from({ length: WAVE_BARS }, (_, index) => (
                <i key={index} />
              ))}
            </span>
            <RoundButton
              icon="square"
              iconSize="sm"
              label={t('next.composer.finishRecording')}
              keys={['Esc']}
              className="hx-recbar__stop"
              busy={recording.busy}
              onClick={props.onFinishRecording}
            />
          </div>
        ) : (
          <div className="hx-composer__bar">
            <PlusMenu
              contexts={props.contexts ?? []}
              onAttach={props.onAttach}
              onContext={(id) => props.onContext?.(id)}
            />
            {picker && <ModelPicker {...picker} />}
            <span className="hx-spacer" />
            {props.onMic && <RoundButton icon="mic" label={t('next.composer.voice')} onClick={props.onMic} />}
            {working && (
              <RoundButton
                icon="square"
                iconSize="sm"
                variant="accent"
                label={t('next.composer.stop')}
                keys={['⌃', 'C']}
                busy={isBusy(stop.phase)}
                onClick={() => stop.run('stop', props.onStop)}
              />
            )}
            {(!working || hasContent) && (
              <RoundButton
                icon="arrow-up"
                variant="accent"
                label={working ? t('next.composer.queue') : t('next.composer.send')}
                keys={['↵']}
                disabled={!canSend}
                onClick={() => submit('queue')}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default Composer;
