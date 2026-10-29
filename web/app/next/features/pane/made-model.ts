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

/** The word for a kind of thing made, when it has no name. */
export const kindWord = (item: MadeItem): string => {
  if (item.kind === 'doc') return t('next.made.doc');
  if (item.kind === 'board') return t('next.made.board');
  return t('next.made.design');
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
