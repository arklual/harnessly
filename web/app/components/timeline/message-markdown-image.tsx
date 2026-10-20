import { useState, type ImgHTMLAttributes } from 'react';
import AttachmentViewer, { type IAttachmentView } from '@/components/agents/inspector/attachment-viewer';

/** A picture inside an answer: a compact preview that opens in the viewer instead of filling the column. */
const MessageMarkdownImage = ({ src, alt }: ImgHTMLAttributes<HTMLImageElement>) => {
  const [viewing, setViewing] = useState<IAttachmentView | null>(null);
  if (typeof src !== 'string' || !src) return null;
  return (
    <>
      <button
        type="button"
        className="tw-msg-figure"
        onClick={() => setViewing({ kind: 'image', url: src, name: alt || 'Изображение' })}
        aria-label={`Открыть ${alt || 'изображение'}`}
      >
        <img src={src} alt={alt ?? ''} loading="lazy" decoding="async" draggable={false} />
      </button>
      <AttachmentViewer item={viewing} onClose={() => setViewing(null)} />
    </>
  );
};

export default MessageMarkdownImage;
