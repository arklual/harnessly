// The stage (the board's .pr-stage and .pr-slot): the slide on screen is its board in a frame drawn at the board's own
// size and scaled to the slot, so the board lays out exactly as it will be shown, printed and recorded. Turning to
// another slide loads its board in a second frame over the first and fades it in when it has loaded, then drops the
// old one. The slot's width is the stylesheet's (`--sw`); a ResizeObserver hands the scale to CSS as `--deck-k`.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import { deckScale } from '@/next/features/designly/deck/layout';

/** The crossfade, ms (the stage's 480 ms motion). */
export const DECK_FADE_MS = 480;

interface IFrame {
  src: string;
  loaded: boolean;
}

export interface IDeckStageProps {
  /** The frame address of the board on screen; null while the slot opens. */
  src: string | null;
  /** The board's size, px. */
  w: number;
  h: number;
  n: number;
  /** The board on screen's frame, for the bridge. */
  frameRef: RefObject<HTMLIFrameElement | null>;
  /** A frame finished loading its board. */
  onLoad: () => void;
  error: string | null;
  onReload: () => void;
  /** Laid over the slide, in the slot: the block frame, the toolbar, pins. */
  overlay?: ReactNode;
  /** Under the slot: notes and pager. */
  below?: ReactNode;
  /** The stage's own pointer handlers (a phone's long press, the pointer of the show). */
  stageRef?: RefObject<HTMLDivElement | null>;
}

const DeckStage = ({
  src,
  w,
  h,
  n,
  frameRef,
  onLoad,
  error,
  onReload,
  overlay,
  below,
  stageRef,
}: IDeckStageProps) => {
  const slotRef = useRef<HTMLDivElement>(null);
  const [frames, setFrames] = useState<IFrame[]>([]);
  // A new address puts a new frame on top; the ones under it stay until it has loaded and faded in.
  if (src !== null && frames[frames.length - 1]?.src !== src) {
    setFrames([...frames.filter((f) => f.loaded && f.src !== src).slice(-1), { src, loaded: false }]);
  }
  const top = frames[frames.length - 1];
  const settled = frames.length > 1 && top?.loaded;
  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(() => setFrames((list) => list.slice(-1)), DECK_FADE_MS);
    return () => clearTimeout(timer);
  }, [settled]);

  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    slot.style.setProperty('--bw', String(w));
    slot.style.setProperty('--bh', String(h));
    const fit = () => slot.style.setProperty('--deck-k', String(deckScale(slot.clientWidth, w)));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(slot);
    return () => watch.disconnect();
  }, [w, h]);

  return (
    <div ref={stageRef} className="hx-deck__stage">
      <div ref={slotRef} className="hx-deck__slot">
        <div className="hx-deck__slide" aria-label={t('next.deck.stage.slide', { n })}>
          {frames.map((frame, i) => {
            const isTop = i === frames.length - 1;
            return (
              <iframe
                key={frame.src}
                ref={isTop ? frameRef : undefined}
                className="hx-deck__frame"
                data-on={frame.loaded ? '1' : '0'}
                src={frame.src}
                title={t('next.deck.stage.slide', { n })}
                tabIndex={isTop ? 0 : -1}
                aria-hidden={isTop ? undefined : true}
                allow="clipboard-write"
                onLoad={() => {
                  setFrames((list) => list.map((f) => (f.src === frame.src ? { ...f, loaded: true } : f)));
                  if (isTop) onLoad();
                }}
              />
            );
          })}
          {error !== null && (
            <div className="hx-deck__failed" role="alert">
              <span>{t('next.deck.stage.loadFailed')}</span>
              <small>{error}</small>
              <button type="button" className="hx-btn" data-size="sm" onClick={onReload}>
                <Icon name="rotate-ccw" size="sm" />
                <span className="hx-btn__text">{t('next.deck.stage.retry')}</span>
              </button>
            </div>
          )}
        </div>
        {overlay}
      </div>
      {below}
    </div>
  );
};

export default DeckStage;
