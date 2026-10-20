import { thumbSlots, type IGalleryImage } from '@/lib/hl-gallery';
import { useIsUploading } from '@/lib/upload-progress';
import type { IAttachmentView } from '@/components/agents/inspector/attachment-viewer';

interface IMessageImageGridProps {
  images: readonly IGalleryImage[];
  onOpen: (item: IAttachmentView) => void;
}

const UploadingMark = ({ url }: { url: string }) =>
  useIsUploading(url) ? (
    <span className="tw-msg-thumb-uploading" role="status" aria-label="Загружается" />
  ) : null;

/** The pictures of a message as small tiles: up to four, the rest folded into a «+N» on the last one. */
const MessageImageGrid = ({ images, onOpen }: IMessageImageGridProps) => {
  const { shown, hidden } = thumbSlots(images.length);
  return (
    <div className="tw-msg-thumbs" data-count={images.length}>
      {images.slice(0, shown).map((image, i) => {
        const folded = hidden > 0 && i === shown - 1;
        return (
          <button
            key={image.key}
            type="button"
            className="tw-msg-thumb"
            onClick={() => onOpen(image)}
            aria-label={folded ? `${image.name} и ещё ${hidden}` : `Открыть ${image.name}`}
          >
            <img src={image.url} alt="" loading="lazy" decoding="async" draggable={false} />
            {folded && <span className="tw-msg-thumb-more">+{hidden}</span>}
            <UploadingMark url={image.url} />
          </button>
        );
      })}
    </div>
  );
};

export default MessageImageGrid;
