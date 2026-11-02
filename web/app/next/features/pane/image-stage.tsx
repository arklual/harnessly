// A picture in the pane: fitted, and it zooms in place with the wheel, a pinch or a double click, a drag pans it (the
// viewer's own gestures, ui/use-image-zoom.ts).
import { useRef } from 'react';
import useImageZoom from '@/next/ui/use-image-zoom';

const ImageStage = ({ src, name }: { src: string; name: string }) => {
  const stage = useRef<HTMLDivElement | null>(null);
  const image = useRef<HTMLImageElement | null>(null);
  useImageZoom(stage, image, true, src);
  return (
    <div className="hx-deliv__stage" ref={stage}>
      <img ref={image} className="hx-deliv__image" src={src} alt={name} draggable={false} />
    </div>
  );
};

export default ImageStage;
