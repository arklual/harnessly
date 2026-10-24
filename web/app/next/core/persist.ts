// What survives F5 (spec §6): composer drafts, outgoing messages the runtime has not shown yet, and the last six
// chats (three turns each) so the first frame after a reload draws before the network. IndexedDB, every call in
// try/catch: in a private window or with storage blocked the page works the same, it only forgets on reload.

import { pageClock } from '@/next/core/clock';
import { setResume } from '@/next/core/realtime/cursors';
import { batch } from '@/next/core/store';
import {
  onRecentChange,
  recentConversations,
  STORED_CHATS,
  STORED_TURNS,
  touchConversation,
} from '@/next/stores/cache';
import {
  entryStore,
  exportFeed,
  feedStore,
  importFeed,
  turnStore,
  type CachedFeed,
} from '@/next/stores/conversation';
import { draftsStore, type Draft, type DraftKey } from '@/next/stores/drafts';
import { messagesStore, putLocal, type MessageView } from '@/next/stores/messages';
import { resumeOf } from '@/next/core/realtime/cursors';
import type { ConvId } from '@/next/protocol/v2';

export type Area = 'drafts' | 'outbox' | 'feeds';
const AREAS: Area[] = ['drafts', 'outbox', 'feeds'];

/** A key-value store per area; never throws, a failure reads as nothing. */
export interface KV {
  get<T>(area: Area, key: string): Promise<T | undefined>;
  set(area: Area, key: string, value: unknown): Promise<void>;
  del(area: Area, key: string): Promise<void>;
  all<T>(area: Area): Promise<[string, T][]>;
}

export function memoryKV(): KV & { dump(): Record<Area, Map<string, unknown>> } {
  const data: Record<Area, Map<string, unknown>> = { drafts: new Map(), outbox: new Map(), feeds: new Map() };
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  return {
    get: async (a, k) => clone(data[a].get(k)) as never,
    set: async (a, k, v) => void data[a].set(k, clone(v)),
    del: async (a, k) => void data[a].delete(k),
    all: async (a) => [...data[a].entries()].map(([k, v]) => [k, clone(v)]) as never,
    dump: () => data,
  };
}

/** The person whose browser data this is when the runtime does not name one (standalone). */
export const LOCAL_PERSON = 'local';

/** One IndexedDB per person: a drafts, outbox or cached chat of one account is never read as another's. */
export const dbNameOf = (person: string): string => `hx-next:${person}`;

export function idbKV(name = dbNameOf(LOCAL_PERSON)): KV {
  let db: Promise<IDBDatabase | null> | null = null;
  const open = () =>
    (db ??= new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => {
          for (const a of AREAS)
            if (!req.result.objectStoreNames.contains(a)) req.result.createObjectStore(a);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));
  const run = async <T>(area: Area, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
    const d = await open();
    if (!d) return undefined;
    return new Promise<T | undefined>((resolve) => {
      try {
        const req = fn(d.transaction(area, mode).objectStore(area));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  };
  return {
    get: (a, k) => run(a, 'readonly', (s) => s.get(k)),
    set: async (a, k, v) => void (await run(a, 'readwrite', (s) => s.put(v, k))),
    del: async (a, k) => void (await run(a, 'readwrite', (s) => s.delete(k))),
    async all<T>(a: Area) {
      const keys = ((await run(a, 'readonly', (s) => s.getAllKeys())) ?? []) as IDBValidKey[];
      const values = ((await run(a, 'readonly', (s) => s.getAll())) ?? []) as T[];
      return keys.length === values.length ? keys.map((k, i) => [String(k), values[i]] as [string, T]) : [];
    },
  };
}

export const DRAFT_DELAY_MS = 300;
export const FEEDS_DELAY_MS = 1000;

/** What the outbox keeps: a message the runtime has not shown yet and that is still meant to go. */
export const keptInOutbox = (m: MessageView): boolean =>
  m.rev === 0 && (m.state.k === 'submitting' || m.state.k === 'failed' || m.state.k === 'uploading');

export interface PersistOptions {
  /** Whose data this is; an outbox record written for someone else is not taken back. */
  person?: string;
  /** false: drafts and chats only; the outbox waits for enableOutbox() (after the person is known). */
  outbox?: boolean;
}

/** An outbox record with the person it was written for. */
type KeptMessage = MessageView & { person?: string };

export interface Persistence {
  person: string;
  /** Resolves when what was kept is back in the stores. */
  ready: Promise<void>;
  /** Takes the outbox back into the stores and starts keeping it; once the person is confirmed. */
  enableOutbox(): Promise<void>;
  /** Writes everything pending now (tests, pagehide). */
  flushNow(): Promise<void>;
  stop(): void;
}

export function startPersistence(kv: KV, o: PersistOptions = {}): Persistence {
  const person = o.person ?? LOCAL_PERSON;
  const clock = pageClock();
  const draftTimers = new Map<DraftKey, unknown>();
  let feedsTimer: unknown = null;
  const pending = new Set<Promise<void>>();
  const track = (p: Promise<void>) => {
    pending.add(p);
    void p.finally(() => pending.delete(p));
  };

  let unOutbox: (() => void) | null = null;
  let stopped = false;
  let outboxLoaded: Promise<void> | null = null;

  const loadOutbox = async () => {
    const kept = await kv.all<KeptMessage>('outbox');
    batch(() => {
      for (const [, { person: owner, ...m }] of kept)
        // A record kept before the page noted when its state began counts from its making.
        if (owner === person && !messagesStore.has(m.clientId))
          putLocal({ ...m, stateAt: m.stateAt ?? m.createdAt });
    });
    if (stopped) return;
    unOutbox = messagesStore.subscribeAll((changed) => {
      for (const id of changed) {
        const m = messagesStore.get(id);
        track(m && keptInOutbox(m) ? kv.set('outbox', id, { ...m, person }) : kv.del('outbox', id));
      }
    });
  };

  const enableOutbox = () => (outboxLoaded ??= loadOutbox().catch(() => {}));

  const ready = (async () => {
    const [drafts, feeds] = await Promise.all([
      kv.all<Draft>('drafts'),
      kv.all<CachedFeed & { rank: number }>('feeds'),
    ]);
    if (o.outbox !== false) await enableOutbox();
    batch(() => {
      for (const [k, d] of drafts) if (!draftsStore.has(k as DraftKey)) draftsStore.set(k as DraftKey, d);
      // The least recent first, so the most recent ends at the head of the cache as it was before the reload.
      for (const [, f] of feeds.sort((a, b) => b[1].rank - a[1].rank)) {
        importFeed(f);
        setResume(f.machineId, `conv:${f.convId}`, { cursor: f.cursor, lastEntryId: f.lastEntryId });
        touchConversation(f.convId);
      }
    });
  })().catch(() => {});

  const writeDraft = (k: DraftKey) => {
    draftTimers.delete(k);
    const d = draftsStore.get(k);
    track(d ? kv.set('drafts', k, d) : kv.del('drafts', k));
  };

  const writeFeeds = async () => {
    feedsTimer = null;
    const keep = recentConversations(STORED_CHATS);
    const have = await kv.all<CachedFeed>('feeds');
    for (const [k] of have) if (!keep.includes(k as ConvId)) await kv.del('feeds', k);
    for (const [rank, conv] of keep.entries()) {
      const machine = feedStore.get(conv)?.machineId;
      const f = machine ? exportFeed(conv, STORED_TURNS, resumeOf(machine, `conv:${conv}`)) : null;
      if (f) await kv.set('feeds', conv, { ...f, rank });
    }
  };

  const unDrafts = draftsStore.subscribeAll((changed) => {
    for (const k of changed) {
      clock.clearTimeout(draftTimers.get(k));
      draftTimers.set(
        k,
        clock.setTimeout(() => writeDraft(k), DRAFT_DELAY_MS),
      );
    }
  });
  const scheduleFeeds = () => {
    if (feedsTimer !== null) return;
    feedsTimer = clock.setTimeout(() => track(writeFeeds()), FEEDS_DELAY_MS);
  };
  const unRecent = onRecentChange(scheduleFeeds);
  // A feed changes far more often than it needs saving: at most once a second, the six recent ones.
  const unFeeds = feedStoreChanges((conv) => {
    if (recentConversations(STORED_CHATS).includes(conv)) scheduleFeeds();
  });

  return {
    person,
    ready,
    enableOutbox,
    async flushNow() {
      for (const [k, t] of draftTimers) {
        clock.clearTimeout(t);
        writeDraft(k);
      }
      if (feedsTimer !== null) {
        clock.clearTimeout(feedsTimer);
        track(writeFeeds());
      }
      while (pending.size > 0) await Promise.all([...pending]);
    },
    stop() {
      stopped = true;
      unDrafts();
      unOutbox?.();
      unRecent();
      unFeeds();
      for (const t of draftTimers.values()) clock.clearTimeout(t);
      if (feedsTimer !== null) clock.clearTimeout(feedsTimer);
    },
  };
}

/** Hears which conversations' feeds changed (rows, turns or entries). */
function feedStoreChanges(fn: (conv: ConvId) => void): () => void {
  const of = (k: string) => k.slice(0, k.indexOf(' ')) as ConvId;
  const a = feedStore.subscribeAll((ks) => ks.forEach((k) => fn(k)));
  const b = turnStore.subscribeAll((ks) => new Set([...ks].map(of)).forEach(fn));
  const c = entryStore.subscribeAll((ks) => new Set([...ks].map(of)).forEach(fn));
  return () => {
    a();
    b();
    c();
  };
}
