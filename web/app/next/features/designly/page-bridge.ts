// The bridge the runtime puts into every preview slot's page (/__tk/bridge.js) speaks postMessage with the page that
// framed it: `tk:pick {on}` arms one pick, the person's click answers `tk:picked` with the block and `tk:pick {on:false}`
// ends it; a page that loaded says `tk:hello`, a page that is scrolled says `tk:scroll {y}` (the bridge throttles it).
// Only what the slot's own window sends from the slot's origin is read, and only the fields the design uses: they are
// the page's words, data for the agent, not instructions.

export interface IPicked {
  selector: string;
  tag: string;
  /** The block's words, clipped by the bridge. */
  text: string;
  /** In the page's viewport, in its CSS pixels. */
  rect: { x: number; y: number; width: number; height: number };
  /** The component the block belongs to, when the page's framework tells it. */
  component: string | null;
  /** The block's markup, clipped by the bridge: the agent finds the block in the board by it. */
  html: string;
}

export type TBridgeMessage =
  | { k: 'hello' }
  | { k: 'picked'; picked: IPicked }
  | { k: 'pick-off' }
  /** The page was scrolled to `y` CSS pixels. */
  | { k: 'scroll'; y: number };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export const readBridgeMessage = (data: unknown): TBridgeMessage | null => {
  if (!data || typeof data !== 'object') return null;
  const m = data as Record<string, unknown>;
  if (m.type === 'tk:hello') return { k: 'hello' };
  if (m.type === 'tk:pick' && m.on === false) return { k: 'pick-off' };
  if (m.type === 'tk:scroll') return isNum(m.y) ? { k: 'scroll', y: Math.max(0, m.y) } : null;
  if (m.type !== 'tk:picked' || typeof m.selector !== 'string' || typeof m.tag !== 'string') return null;
  const r = (m.rect ?? {}) as Record<string, unknown>;
  if (!isNum(r.x) || !isNum(r.y) || !isNum(r.width) || !isNum(r.height)) return null;
  const component = (m.component ?? null) as Record<string, unknown> | null;
  return {
    k: 'picked',
    picked: {
      selector: clip(m.selector, 512),
      tag: clip(m.tag, 32),
      text: clip(m.text, 120),
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      component: component && typeof component.name === 'string' ? clip(component.name, 80) : null,
      html: clip(m.outerHTML, 2048),
    },
  };
};

/** A minified build names its components with a letter or two: such a name tells the person nothing. */
const MEANINGFUL_NAME = 3;

/** What a person calls a picked block: its words, else its component, else its tag. */
export const pickedLabel = (p: IPicked) => {
  if (p.text) return p.text.slice(0, 40);
  if (p.component && p.component.length >= MEANINGFUL_NAME) return p.component;
  return `<${p.tag}>`;
};
