// What the «Сделано в этом чате» block draws, off the runtime's list and the chat's pictures: no React, no network.
// Pictures come from the snapshot the page already holds; documents, boards and designs from GET …/made.
import { parsePage, type ChatMade, type MadeItem, type Picture, type Shot } from '@/next/protocol/v2';
import { t } from '@/next/i18n';

export interface IMadeImage {
  id: string;
  name: string;
  /** When it was looked at; null for a picture only named in a message. */
  at: number | null;
  /** The subagent that looked at it; null for the agent itself. */
  agent: string | null;
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/**
 * Shots (newest first), then the pictures messages named (the latest last on the wire, so turned about); a picture
 * whose file is already a shot is not shown twice.
 */
export const mergeImages = (shots: readonly Shot[], pictures: readonly Picture[]): IMadeImage[] => {
  const named = new Set(shots.map((x) => x.name));
  const seen = new Set(shots.map((x) => x.id));
  const out: IMadeImage[] = shots.map((x) => ({ id: x.id, name: x.name, at: x.at, agent: x.agent ?? null }));
  for (const picture of [...pictures].reverse()) {
    const name = baseName(picture.text);
    if (seen.has(picture.id) || named.has(name)) continue;
    seen.add(picture.id);
    out.push({ id: picture.id, name, at: null, agent: null });
  }
  return out;
};

/** The id of an item among the cards. */
export const madeKey = (item: MadeItem): string => `${item.kind}:${item.ref}`;

const ICON_OF: Record<MadeItem['kind'], string> = {
  doc: 'file-text',
  board: 'layout-dashboard',
  design: 'palette',
};

export const iconOf = (item: MadeItem): string =>
  item.kind === 'design' && item.designKind === 'slides' ? 'presentation' : ICON_OF[item.kind];

/** The host of a link, short; empty for a design or text that is not a link. */
export const hostOf = (item: MadeItem): string => {
  if (item.kind === 'design') return '';
  try {
    return new URL(item.ref).host;
  } catch {
    return '';
  }
};

// A page is one thing whatever address it was met by: the portal's `/a/<slug>`, a board's `/b/<slug>?k=…`, the platform's
// reader `/…/docs/<slug>`. The slug (with the kind) names it; any other address is itself without its query and hash.
const PAGE_PATH = /^\/(?:.*\/)?(a|b|docs)\/([\w-]+)\/?$/;

/** What makes two items one: the same page by its slug, the same address, the same design. */
export const sameKey = (item: MadeItem): string => {
  if (item.kind === 'design') return `design:${item.ref}`;
  try {
    const url = new URL(item.ref);
    const page = PAGE_PATH.exec(url.pathname);
    if (page) return `${item.kind}:${page[1] === 'b' ? 'b' : 'a'}:${page[2]}`;
    return `${item.kind}:${url.host}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return `${item.kind}:${item.ref}`;
  }
};

/**
 * Each thing once, in the order it first stands (newest first, as the runtime sends it). Of two that are one, the
 * newest time, a title once known and a board's key once seen are kept.
 */
export const dedupeMade = (items: readonly MadeItem[]): MadeItem[] => {
  const at = new Map<string, number>();
  const out: MadeItem[] = [];
  for (const item of items) {
    const key = sameKey(item);
    const had = at.get(key);
    if (had === undefined) {
      at.set(key, out.length);
      out.push(item);
      continue;
    }
    const have = out[had];
    const keyed = (ref: string) => ref.includes('?k=');
    out[had] = {
      ...have,
      at: Math.max(have.at, item.at) as MadeItem['at'],
      title: have.title !== '' ? have.title : item.title,
      ref: keyed(item.ref) && !keyed(have.ref) ? item.ref : have.ref,
      op: item.op === 'created' ? item.op : have.op,
    };
  }
  return out;
};

/** The word for a kind of thing made, when it has no name. */
export const kindWord = (item: MadeItem): string => {
  if (item.kind === 'doc') return t('next.made.doc');
  if (item.kind === 'board') return t('next.made.board');
  return t('next.made.design');
};

/** Where a page lives, short: its host and, for a page named by a slug, the slug (what tells two unnamed ones apart). */
export const whereOf = (item: MadeItem): string => {
  const host = hostOf(item);
  const slug = item.kind === 'design' ? null : PAGE_PATH.exec(pathOf(item.ref))?.[2];
  return slug ? `${host}/${slug}` : host;
};

const pathOf = (ref: string): string => {
  try {
    return new URL(ref).pathname;
  } catch {
    return '';
  }
};

/** Under a card's name: the host of a link, the kind of a design. */
export const aboutOf = (item: MadeItem): string => {
  if (item.kind !== 'design') return hostOf(item);
  if (item.designKind === 'site') return t('next.made.site');
  if (item.designKind === 'slides') return t('next.made.slides');
  if (item.designKind === 'ds') return t('next.made.ds');
  return '';
};

// ── Kept for the next load of the page, so the block draws at once while the runtime answers ──

const KEY = 'hx-next:made:v1';
const KEPT_CHATS = 12;

const storage = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

const readAll = (): Record<string, unknown> => {
  try {
    const raw = storage()?.getItem(KEY);
    const doc: unknown = raw ? JSON.parse(raw) : null;
    return typeof doc === 'object' && doc !== null && !Array.isArray(doc)
      ? (doc as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

const memory = new Map<string, ChatMade>();
/** Chats storage was asked about and had nothing: not read again on every draw. */
const missed = new Set<string>();

/** The list last seen in the chat; null when there is none (or what was kept is not a list). */
export const cachedMade = (conv: string): ChatMade | null => {
  const here = memory.get(conv);
  if (here) return here;
  if (missed.has(conv)) return null;
  const kept = readAll()[conv];
  if (kept === undefined) {
    missed.add(conv);
    return null;
  }
  try {
    const made = parsePage.made(kept);
    memory.set(conv, made);
    return made;
  } catch {
    missed.add(conv);
    return null;
  }
};

/** Remembers the list of a chat; the least recently written chats are forgotten. */
export const rememberMade = (conv: string, made: ChatMade): void => {
  memory.set(conv, made);
  missed.delete(conv);
  try {
    const all = readAll();
    delete all[conv];
    const kept = Object.entries({ ...all, [conv]: made }).slice(-KEPT_CHATS);
    storage()?.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // A full or private storage: the list is kept for this page only.
  }
};

/** Forgets what was kept (tests). */
export const resetMade = (): void => {
  memory.clear();
  missed.clear();
  try {
    storage()?.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
};
