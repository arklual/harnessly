// The black shape flowing between the smart notice and a drop in the chat's column: one black layer over the window,
// as big as both places together, shows only the window of the one it leaves and springs (clip-path and its corners)
// into the window of the one it comes to. Only clip-path and opacity move, so it plays on the compositor. The places
// themselves stay hidden while it flies (the caller hides them) and show when it lands.

/** response 0.5 s, damping 0.8: 1.4 % over, 680 ms (the same family as the notice's --sn-spring). */
const FLOW =
  'linear(0, 0.05, 0.1583, 0.292, 0.4297, 0.5582, 0.6707, 0.7644, 0.8392, 0.8985, 0.9405, 0.9702, 0.9902, 1.0028, ' +
  '1.01, 1.0134, 1.0143, 1.0136, 1.012, 1.0101, 1.0082, 1.0063, 1.0047, 1.0034, 1.0023, 1.0015, 1)';
export const FLY_MS = 680;

export interface IFlyEnd {
  rect: DOMRect;
  radius: number;
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Flies the black shape from one place to another; resolves when it has landed (at once without motion). */
export const fly = (from: IFlyEnd, to: IFlyEnd): Promise<void> => {
  if (reduced() || from.rect.width === 0 || to.rect.width === 0) return Promise.resolve();
  const left = Math.min(from.rect.left, to.rect.left);
  const top = Math.min(from.rect.top, to.rect.top);
  const right = Math.max(from.rect.right, to.rect.right);
  const bottom = Math.max(from.rect.bottom, to.rect.bottom);
  const layer = document.createElement('div');
  layer.className = 'hx-sn-fly';
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${right - left}px`,
    height: `${bottom - top}px`,
  });
  const inset = ({ rect, radius }: IFlyEnd) =>
    `inset(${rect.top - top}px ${right - rect.right}px ${bottom - rect.bottom}px ${rect.left - left}px round ${radius}px)`;
  document.body.append(layer);
  const run = layer.animate([{ clipPath: inset(from) }, { clipPath: inset(to) }], {
    duration: FLY_MS,
    easing: FLOW,
    fill: 'forwards',
  });
  return run.finished
    .catch(() => undefined)
    .then(() => {
      // The place it came to shows under it now; the layer goes in a blink.
      const out = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
      void out.finished.catch(() => undefined).then(() => layer.remove());
    });
};
