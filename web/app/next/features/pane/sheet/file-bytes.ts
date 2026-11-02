// Reading a file's revision and writing the file back whole, for what the pane edits as bytes (a spreadsheet). A file that
// changed since it was read is refused, not overwritten.
import { runtimePath } from '@/next/core/net/machine';
import type { MachineId } from '@/next/protocol/v2';

type TPath = Parameters<typeof runtimePath>[0];

const route = (m: MachineId, query: string) => runtimePath(`/api/v2/file-bytes?${query}` as TPath, m);

export class FileConflict extends Error {}

export const fileRevision = async (m: MachineId, path: string, signal?: AbortSignal): Promise<string> => {
  const res = await fetch(route(m, `path=${encodeURIComponent(path)}`), {
    credentials: 'same-origin',
    signal,
  });
  const doc = (await res.json().catch(() => null)) as { revision?: unknown; error?: unknown } | null;
  if (!res.ok || typeof doc?.revision !== 'string')
    throw new Error(String(doc?.error ?? `HTTP ${res.status}`));
  return doc.revision;
};

/** Saves over the revision that was read; `revision` null writes whatever is there now. Answers the new revision. */
export const saveFileBytes = async (
  m: MachineId,
  path: string,
  bytes: Uint8Array,
  revision: string | null,
): Promise<string> => {
  const query = `path=${encodeURIComponent(path)}${revision === null ? '' : `&revision=${encodeURIComponent(revision)}`}`;
  const res = await fetch(route(m, query), {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes as BodyInit,
  });
  const doc = (await res.json().catch(() => null)) as { revision?: unknown; error?: unknown } | null;
  if (res.status === 409) throw new FileConflict('conflict');
  if (!res.ok || typeof doc?.revision !== 'string')
    throw new Error(String(doc?.error ?? `HTTP ${res.status}`));
  return doc.revision;
};
