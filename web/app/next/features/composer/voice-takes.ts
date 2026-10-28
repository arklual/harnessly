// TCK-3244. Every dictation is kept in the browser while it is recorded (IndexedDB, a database of its own), so a dropped
// link, a release of the machine or F5 does not lose it: what could not be recognized stays as a failed take and is
// recognized again later, by hand or by itself once the machine is back. A recognized take is kept a day (the «I erased
// the text» case) and then forgotten. A take still being recorded in another tab writes `seen` every second; a page
// that finds one silent for longer counts it as interrupted. Every storage call is in try/catch: without IndexedDB
// dictation works the same, it only forgets on reload.
import { createKeyedStore, sameItems, useAll } from '@/next/core/store';
import { uuidv7 } from '@/next/core/ids';
import type { MachineId, Ms } from '@/next/protocol/v2';

export type TakeState = 'live' | 'failed' | 'done';

export interface VoiceTake {
  id: string;
  machine: MachineId;
  at: Ms;
  /** The last time the recording page wrote it. */
  seen: Ms;
  mime: string;
  /** How long it is, by the recording's clock. */
  ms: number;
  state: TakeState;
  /** What was recognized; null until then. */
  text: string | null;
  audio: Blob;
}

const DB = 'hx-voice';
const STORE = 'takes';
/** A recognized take is kept this long. */
const KEEP_DONE_MS = 24 * 60 * 60 * 1000;
/** A live take nobody wrote for this long belongs to a page that is gone. */
const SILENT_MS = 10_000;

export const takesStore = createKeyedStore<string, VoiceTake>();

let db: Promise<IDBDatabase | null> | null = null;

const open = (): Promise<IDBDatabase | null> => {
  if (db) return db;
  db = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return db;
};

const run = async <T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> => {
  const base = await open();
  if (!base) return undefined;
  return new Promise((resolve) => {
    try {
      const req = fn(base.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
};

const write = (take: VoiceTake) => {
  takesStore.set(take.id, take);
  void run('readwrite', (store) => store.put(take));
};

let loaded: Promise<void> | null = null;

/** Reads what the earlier pages left: interrupted recordings become failed takes, old recognized ones go. */
export const loadTakes = (): Promise<void> => {
  if (loaded) return loaded;
  loaded = (async () => {
    const all = (await run<VoiceTake[]>('readonly', (store) => store.getAll())) ?? [];
    const now = Date.now();
    for (const take of all) {
      if (takesStore.has(take.id)) continue;
      if (take.state === 'done' && now - take.at > KEEP_DONE_MS) {
        void run('readwrite', (store) => store.delete(take.id));
        continue;
      }
      if (take.state === 'live' && now - take.seen > SILENT_MS) write({ ...take, state: 'failed' });
      else takesStore.set(take.id, take);
    }
  })();
  return loaded;
};

export const startTake = (machine: MachineId, mime: string): VoiceTake => {
  const now = Date.now();
  const take: VoiceTake = {
    id: uuidv7(now),
    machine,
    at: now,
    seen: now,
    mime,
    ms: 0,
    state: 'live',
    text: null,
    audio: new Blob([], { type: mime }),
  };
  write(take);
  return take;
};

/** The recording so far; written at most once a second while it goes on. */
export const recordTake = (id: string, chunks: Blob[]) => {
  const take = takesStore.get(id);
  if (!take) return;
  const now = Date.now();
  write({ ...take, seen: now, ms: now - take.at, audio: new Blob(chunks, { type: take.mime }) });
};

export const failTake = (id: string) => {
  const take = takesStore.get(id);
  if (take && take.state !== 'done') write({ ...take, state: 'failed' });
};

export const finishTake = (id: string, text: string) => {
  const take = takesStore.get(id);
  if (take) write({ ...take, state: 'done', text });
};

export const dropTake = (id: string) => {
  takesStore.delete(id);
  void run('readwrite', (store) => store.delete(id));
};

/** The machine's takes that wait to be recognized, oldest first. */
export const useFailedTakes = (machine: MachineId | null): VoiceTake[] =>
  useAll(
    takesStore,
    (s) =>
      [...s.values()]
        .filter((take) => take.machine === machine && take.state === 'failed')
        .sort((a, b) => a.at - b.at),
    sameItems,
  );
