// A picture opened from its square: full size over a scrim, it grows in and shrinks out; Esc, the scrim and the cross close it.
import { useEffect, useRef } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import { usePortalContainer } from '@/next/ui/portal';
import { usePresence } from '@/next/ui/presence';
import { createPortal } from 'react-dom';

export const IMAGE_VIEW_EXIT_MS = 200;

export interface IImageViewItem {
  src: string;
  name: string;
}

interface IImageViewProps {
  item: IImageViewItem | null;
  onClose: () => void;
}

const ImageView = ({ item, onClose }: IImageViewProps) => {
  const { value, state } = usePresence(item, IMAGE_VIEW_EXIT_MS);
  const container = usePortalContainer();
  const ref = useRef<HTMLDivElement>(null);
  const open = item !== null;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!value) return null;
  const body = (
    <div
      ref={ref}
      className="hx-imgview"
      data-state={state}
      role="dialog"
      aria-modal="true"
      aria-label={value.name}
      tabIndex={-1}
      onClick={onClose}
    >
      <img className="hx-imgview__img" src={value.src} alt={value.name} />
      <span className="hx-imgview__name">{value.name}</span>
      <button
        type="button"
        className="hx-imgview__x"
        aria-label={t('next.imageView.close')}
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
    </div>
  );
  return container?.current ? createPortal(body, container.current) : body;
};

export default ImageView;
