// An attachment's square in a message or the queue: the picture itself when the page can reach it, else its icon.
// Where pictures come from is the screen's business (AttachmentSrc); a picture that does not load shows a «Повторить»
// on its square, and a press asks the picture again. A picture opens full size on a click.
import { createContext, useContext, useState } from 'react';
import Icon from '@/next/ui/icon';
import ImageView from '@/next/ui/image-view';
import { t } from '@/next/i18n';

export interface IThumbAttachment {
  id: string;
  kind: string;
  name: string;
}

/** Where an attachment's picture is, null when there is none to show. */
export const AttachmentSrc = createContext<(item: IThumbAttachment) => string | null>(() => null);

interface IAttachmentThumbProps {
  item: IThumbAttachment;
  className: string;
}

const AttachmentThumb = ({ item, className }: IAttachmentThumbProps) => {
  const srcOf = useContext(AttachmentSrc);
  const [broken, setBroken] = useState(false);
  const [round, setRound] = useState(0);
  const [viewing, setViewing] = useState(false);
  const picture = item.kind === 'image' ? srcOf(item) : null;
  if (picture && broken)
    return (
      <button
        type="button"
        className={className}
        data-broken="true"
        aria-label={`${item.name}. ${t('next.load.picture')}`}
        title={t('next.load.picture')}
        onClick={(event) => {
          event.stopPropagation();
          setBroken(false);
          setRound((n) => n + 1);
        }}
      >
        <Icon name="rotate-ccw" size="sm" />
      </button>
    );
  const src = picture;
  if (!src)
    return (
      <span className={className}>
        <Icon name={item.kind === 'image' ? 'image' : 'file-text'} size="sm" />
      </span>
    );
  return (
    <>
      <button
        type="button"
        className={className}
        data-pic="true"
        aria-label={item.name}
        onClick={(event) => {
          event.stopPropagation();
          setViewing(true);
        }}
      >
        <img key={round} src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      </button>
      <ImageView item={viewing ? { src, name: item.name } : null} onClose={() => setViewing(false)} />
    </>
  );
};

export default AttachmentThumb;
