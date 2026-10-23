// An attachment's square in a message or the queue: the picture itself when the page can reach it, else its icon.
// Where pictures come from is the screen's business (AttachmentSrc); a picture that does not load falls back too.
import { createContext, useContext, useState } from 'react';
import Icon from '@/next/ui/icon';

export interface IThumbAttachment {
  id: string;
  kind: string;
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
  const src = item.kind === 'image' && !broken ? srcOf(item) : null;
  return (
    <span className={className} data-pic={src ? 'true' : undefined}>
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <Icon name={item.kind === 'image' ? 'image' : 'file-text'} size="sm" />
      )}
    </span>
  );
};

export default AttachmentThumb;
