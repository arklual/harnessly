// A file the agent handed to the person: its name biggest, its kind and size under it, then «Открыть сбоку» (the right
// pane) and «Скачать». The browser has already saved it once when it came (auto-download.ts); the card is to open it or
// save it again. Only the call that names the file makes one: files the agent merely wrote never do.
import type { TurnOutput } from '@/next/features/chat/types';
import { bytes } from '@/next/features/pane/machine/charts';
import Icon from '@/next/ui/icon';
import { t } from '@/next/i18n';

interface IDeliveryCardProps {
  output: TurnOutput;
  index: number;
  onOpen?: (output: TurnOutput) => void;
  downloadUrl?: (path: string, output?: TurnOutput) => string;
}

const iconOf = (mime: string | undefined): string => {
  if (!mime) return 'file-text';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'film';
  if (mime.startsWith('audio/')) return 'music';
  if (mime === 'application/zip' || mime === 'application/gzip' || mime === 'application/x-tar')
    return 'files';
  if (mime.includes('spreadsheet') || mime === 'text/csv' || mime === 'application/vnd.ms-excel')
    return 'file-spreadsheet';
  if (mime === 'text/html' || mime === 'application/json') return 'file-code';
  return 'file-text';
};

/** What kind of file it is, as the person names it: its extension in capitals (PDF, ZIP, HTML), else the type's. */
export const kindOf = (output: Pick<TurnOutput, 'name' | 'ref' | 'mime'>): string => {
  const name = output.name ?? output.ref;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1) : '';
  if (ext && ext.length <= 5) return ext.toUpperCase();
  if (!output.mime || output.mime === 'application/octet-stream') return t('next.delivered.file');
  return (output.mime.split('/')[1] ?? output.mime).toUpperCase();
};

const metaOf = (output: TurnOutput): string =>
  output.size === undefined ? kindOf(output) : `${kindOf(output)} · ${bytes(output.size)}`;

const DeliveryCard = ({ output, index, onOpen, downloadUrl }: IDeliveryCardProps) => {
  const body = (
    <>
      <span className="hx-file__ico" data-tone="accent">
        <Icon name={iconOf(output.mime)} />
      </span>
      <span className="hx-file__text">
        <span className="hx-file__name">{output.title}</span>
        <span className="hx-file__meta">{metaOf(output)}</span>
      </span>
    </>
  );
  const href = downloadUrl?.(output.ref, output);
  const open = onOpen ? () => onOpen(output) : null;
  return (
    <div className="hx-file hx-file--delivery" data-j={index}>
      {open ? (
        <button type="button" className="hx-file__open" onClick={open}>
          {body}
        </button>
      ) : (
        <div className="hx-file__open">{body}</div>
      )}
      {(open || href) && (
        <div className="hx-file__acts">
          {open && (
            <button type="button" className="hx-file__act" onClick={open}>
              <Icon name="panel-right" size="sm" />
              {t('next.delivered.open')}
            </button>
          )}
          {href && (
            <a className="hx-file__act" href={href} download>
              <Icon name="download" size="sm" />
              {t('next.delivered.save')}
            </a>
          )}
        </div>
      )}
    </div>
  );
};

export default DeliveryCard;
