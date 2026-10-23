// The conversation's folder over v2 (GET .../files and .../file): a folder's entries, folders first, and a text file's
// content; paths are relative to the conversation's cwd. Refusals come in the runtime's own words.
import { wordedPage } from '@/next/core/net/worded';
import { parseFileRefusal, parsePage, type ConvId, type MachineId } from '@/next/protocol/v2';

const base = (conv: ConvId) => `/conversations/${encodeURIComponent(conv)}` as const;

export const listFolder = (m: MachineId, conv: ConvId, path: string, signal?: AbortSignal) =>
  wordedPage(m, `${base(conv)}/files?path=${encodeURIComponent(path)}`, parsePage.files, parseFileRefusal, {
    signal,
  });

export const readFile = (m: MachineId, conv: ConvId, path: string, signal?: AbortSignal) =>
  wordedPage(m, `${base(conv)}/file?path=${encodeURIComponent(path)}`, parsePage.file, parseFileRefusal, {
    signal,
  });
