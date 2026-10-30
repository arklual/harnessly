// The create screen of a video (the deck's «Создание»): the brief with attachments, the design system chip, and the
// video's choices under the field — formats 16:9 / 9:16 / both, the length («Не важно», 15 s, 30 s, 1 min, 3 min) and
// subtitles. A brief sent waits for the runtime; a refusal is said by the caller and the brief stays.
import { useRef, useState, type KeyboardEvent } from 'react';
import { useUploads } from '@/next/bindings/use-uploads';
import { deckTitleOf } from '@/next/features/designly/deck/create-settings';
import DsPicker from '@/next/features/designly/ds-picker';
import ModelPicker, { type IModelPickerProps } from '@/next/features/composer/model-picker';
import type { IDesignSystem } from '@/next/features/designly/api';
import {
  DEFAULT_VIDEO_SETTINGS,
  VIDEO_FORMATS_PICK,
  toWireVideo,
  type IVideoCreateSettings,
  type TVideoFormatsPick,
} from '@/next/features/designly/video/video-create-settings';
import { VIDEO_FORMAT, VIDEO_SECONDS_CHOICES } from '@/next/features/designly/video/types';
import type { DesignlyVideo, MachineId } from '@/next/protocol/v2';
import { clearDraft, setDraftText, useDraft, type DesignDraftKey } from '@/next/stores/drafts';
import Icon from '@/next/ui/icon';
import Segmented from '@/next/ui/segmented';
import { t } from '@/next/i18n';

/** The draft of the create screen: the brief typed on Designly's start goes with the person here. */
export const VIDEO_NEW_DRAFT: DesignDraftKey = 'design:new-video';

export interface IVideoCreateInput {
  title: string;
  brief: string;
  video: DesignlyVideo;
  /** The machine's design system the video is built on; null for none. */
  designSystem: string | null;
  attachmentIds: string[];
}

export interface IVideoCreateProps {
  machine: MachineId;
  /** The design systems the machine has (the same offer as a site's start). */
  systems: readonly IDesignSystem[];
  onBack: () => void;
  /** The agent that draws and the machine it runs on, as a new chat picks them; null until the machine's agents are read. */
  model?: IModelPickerProps | null;
  /** Sends the brief; resolves once the runtime made the project, rejects when it did not (the screen stays). */
  onCreate: (input: IVideoCreateInput) => Promise<void>;
}

const FORMAT_LABEL = {
  landscape: VIDEO_FORMAT.landscape,
  portrait: VIDEO_FORMAT.portrait,
  both: null,
} as const satisfies Record<TVideoFormatsPick, string | null>;

const formatOptions = (): { value: TVideoFormatsPick; label: string }[] =>
  Object.values(VIDEO_FORMATS_PICK).map((value) => ({
    value,
    label: FORMAT_LABEL[value] ?? t('next.video.create.both'),
  }));

const SECONDS_KEY = {
  15: 'next.video.create.sec15',
  30: 'next.video.create.sec30',
  60: 'next.video.create.sec60',
  180: 'next.video.create.sec180',
} as const;

/** A length choice as a string value of the segmented control; '' is «Не важно». */
const secondsLabel = (seconds: number | null): string => {
  if (seconds === null) return t('next.video.create.anyLength');
  return t(SECONDS_KEY[seconds as keyof typeof SECONDS_KEY]);
};

const VideoCreate = ({ machine, systems, model = null, onBack, onCreate }: IVideoCreateProps) => {
  const draft = useDraft(VIDEO_NEW_DRAFT);
  const brief = draft?.text ?? '';
  const uploads = useUploads(machine, VIDEO_NEW_DRAFT, draft?.attachments ?? []);
  const [settings, setSettings] = useState<IVideoCreateSettings>(DEFAULT_VIDEO_SETTINGS);
  const [ds, setDs] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const send = () => {
    const text = brief.trim();
    if (sending) return;
    // An empty field is not an error: the button takes the person back to it, as Designly's start does.
    if (!text) {
      field.current?.focus();
      return;
    }
    setSending(true);
    void onCreate({
      title: deckTitleOf(text),
      brief: text,
      video: toWireVideo(settings),
      designSystem: ds,
      attachmentIds: uploads.ready.map((a) => a.id),
    })
      .then(() => {
        clearDraft(VIDEO_NEW_DRAFT);
        uploads.reset();
      })
      // A refusal is said by the caller; the brief stays in the field to send again.
      .catch(() => undefined)
      .finally(() => setSending(false));
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  const busy = sending || uploads.uploading;
  const lengths = VIDEO_SECONDS_CHOICES.map((seconds) => ({
    value: seconds === null ? 'any' : String(seconds),
    label: secondsLabel(seconds),
  }));
  return (
    <section className="hx-deck-new hx-video-new" data-screen="create">
      <header className="hx-deck-new__bar">
        <button
          type="button"
          className="hx-btn"
          data-variant="ghost"
          data-size="sm"
          data-shape="icon"
          aria-label={t('next.video.shell.back')}
          onClick={onBack}
        >
          <Icon name="arrow-left" />
        </button>
        <div className="hx-deck-new__addr">
          <b>{t('next.tabs.designly')}</b>
          <span>/</span>
          <em>{t('next.video.create.title')}</em>
        </div>
      </header>

      <div className="hx-deck-new__stage">
        <h2>{t('next.video.create.title')}</h2>
        <div className="hx-deck-box">
          <textarea
            ref={field}
            aria-label={t('next.video.create.brief')}
            placeholder={t('next.video.create.placeholder')}
            value={brief}
            disabled={sending}
            onChange={(event) => setDraftText(VIDEO_NEW_DRAFT, event.target.value)}
            onKeyDown={onKey}
          />
          {uploads.attachments.length > 0 && (
            <div className="hx-deck-files">
              {uploads.attachments.map((a) => (
                <span key={a.id} className="hx-deck-file" data-state={a.status} title={a.error ?? undefined}>
                  <Icon name={a.status === 'uploading' ? 'loader-circle' : 'file-text'} size="sm" />
                  {a.name}
                  {a.status === 'error' && (
                    <button
                      type="button"
                      aria-label={t('next.composer.retryAttachment', { name: a.name })}
                      onClick={() => uploads.onRetry(a.id)}
                    >
                      <Icon name="rotate-ccw" size="sm" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t('next.composer.removeAttachment', { name: a.name })}
                    onClick={() => uploads.onRemove(a.id)}
                  >
                    <Icon name="x" size="sm" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="hx-deck-boxrow">
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              tabIndex={-1}
              onChange={(event) => {
                uploads.onFiles([...(event.target.files ?? [])]);
                event.target.value = '';
              }}
            />
            <button
              type="button"
              className="hx-btn"
              data-variant="ghost"
              data-size="sm"
              data-shape="icon"
              aria-label={t('next.video.create.attach')}
              onClick={() => picker.current?.click()}
            >
              <Icon name="paperclip" />
            </button>
            <DsPicker
              systems={systems}
              value={ds}
              shown
              variant="chip"
              emptyLabel={t('next.video.create.dsChip')}
              onChange={setDs}
            />
            <button
              type="button"
              className="hx-deck-chip"
              data-on={settings.subs ? '1' : '0'}
              aria-pressed={settings.subs}
              onClick={() => setSettings({ ...settings, subs: !settings.subs })}
            >
              {t('next.video.create.subs')}
            </button>
            <span className="hx-deck-boxrow__grow" />
            {model && <ModelPicker {...model} />}
            <button
              type="button"
              className="hx-btn"
              data-variant="primary"
              data-size="sm"
              data-busy={busy || undefined}
              aria-busy={busy || undefined}
              disabled={busy}
              onClick={send}
            >
              {t('next.video.create.submit')}
            </button>
          </div>
        </div>

        <div className="hx-video-opts">
          <Segmented
            label={t('next.video.create.formats')}
            value={settings.formats}
            options={formatOptions()}
            onChange={(formats) => setSettings({ ...settings, formats })}
            disabled={sending}
          />
          <Segmented
            label={t('next.video.create.length')}
            value={settings.seconds === null ? 'any' : String(settings.seconds)}
            options={lengths}
            onChange={(value) =>
              setSettings({ ...settings, seconds: value === 'any' ? null : Number(value) })
            }
            disabled={sending}
          />
        </div>
      </div>
    </section>
  );
};

export default VideoCreate;
