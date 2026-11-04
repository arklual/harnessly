// What the bridge of a preview slot (web/app/lib/hl-preview/bridge-core.ts) tells the pane's browser tab about the page
// in it: it is up, it went to another address, the person picked an element, picking ended; and what the slot's offer
// page asks (open the site a redirect leads to). The page is foreign code: every field is checked, the rest dropped.

export interface IFramePicked {
  selector: string;
  tag: string;
  text: string;
  /** In the page's viewport, in its CSS pixels. */
  rect: { x: number; y: number; width: number; height: number };
  html: string;
  /** The component the element belongs to and where it is written, when the page's framework tells it. */
  component: { name: string; file: string | null; line: number | null } | null;
  /** The page's address in the slot. */
  url: string;
}

export type TFrameMessage =
  | { k: 'hello'; url: string }
  | { k: 'nav'; url: string; title: string }
  | { k: 'pick'; on: boolean }
  | { k: 'picked'; picked: IFramePicked }
  /** The offer page of a redirect to another site: the person pressed «Открыть». */
  | { k: 'open'; url: string };

const MAX_TEXT = 200;
const MAX_SELECTOR = 400;
const MAX_HTML = 2048;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

const httpUrl = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
};

const componentOf = (v: unknown): IFramePicked['component'] => {
  if (!isRecord(v) || typeof v.name !== 'string' || !v.name) return null;
  const source = isRecord(v.source) ? v.source : null;
  const file = source && typeof source.file === 'string' ? source.file.slice(0, MAX_TEXT) : null;
  const line = source && isNum(source.line) ? Math.floor(source.line) : null;
  return { name: v.name.slice(0, MAX_TEXT), file, line };
};

const pickedOf = (m: Record<string, unknown>): IFramePicked | null => {
  const { rect } = m;
  const url = httpUrl(m.url);
  if (typeof m.selector !== 'string' || !m.selector || url === null || !isRecord(rect)) return null;
  if (!isNum(rect.x) || !isNum(rect.y) || !isNum(rect.width) || !isNum(rect.height)) return null;
  return {
    selector: m.selector.slice(0, MAX_SELECTOR),
    tag: str(m.tag, 40),
    text: str(m.text, MAX_TEXT),
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    html: str(m.outerHTML, MAX_HTML),
    component: componentOf(m.component),
    url,
  };
};

export const readFrameMessage = (data: unknown): TFrameMessage | null => {
  if (!isRecord(data)) return null;
  switch (data.type) {
    case 'tk:hello': {
      const url = httpUrl(data.url);
      return url ? { k: 'hello', url } : null;
    }
    case 'tk:nav': {
      const url = httpUrl(data.url);
      return url ? { k: 'nav', url, title: str(data.title, MAX_TEXT) } : null;
    }
    case 'tk:pick':
      return typeof data.on === 'boolean' ? { k: 'pick', on: data.on } : null;
    case 'tk:picked': {
      const picked = pickedOf(data);
      return picked ? { k: 'picked', picked } : null;
    }
    case 'tk:open': {
      const url = httpUrl(data.url);
      return url ? { k: 'open', url } : null;
    }
    default:
      return null;
  }
};

/** The page's own address for an address in its slot: the slot's origin is the site's (or the server's). */
export const siteUrlOf = (slotUrl: string, slotOrigin: string, siteOrigin: string): string | null => {
  try {
    const u = new URL(slotUrl);
    if (u.origin !== slotOrigin) return null;
    return `${siteOrigin}${u.pathname}${u.search}${u.hash}`;
  } catch {
    return null;
  }
};

const HTML_IN_WORDS = 600;

/** What a comment on an element puts into the chat's field: where it is, what it is and what the person said. */
export const pickedWords = (
  picked: IFramePicked,
  pageUrl: string,
  comment: string,
  labels: IPickedLabels,
): string => {
  const lines = [`${labels.element} ${pageUrl}`];
  const what = picked.text
    ? `<${picked.tag}> \`${picked.selector}\` — «${picked.text}»`
    : `<${picked.tag}> \`${picked.selector}\``;
  lines.push(what);
  if (picked.component) {
    const where = picked.component.file
      ? ` (${picked.component.file}${picked.component.line !== null ? `:${picked.component.line}` : ''})`
      : '';
    lines.push(`${labels.component} ${picked.component.name}${where}`);
  }
  if (picked.html && picked.html.length <= HTML_IN_WORDS) lines.push('```html', picked.html, '```');
  if (comment.trim()) lines.push(`${labels.comment} ${comment.trim()}`);
  return lines.join('\n');
};

export interface IPickedLabels {
  element: string;
  component: string;
  comment: string;
}
