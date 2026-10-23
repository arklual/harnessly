// The files of a draft: pick, upload ahead of sending (spec §3), show the progress, keep the uploaded ones in the
// draft. A failed one stays with its reason until it is removed; nothing uploads for ever (the upload ends on silence).
import { useCallback, useRef, useState } from 'react';
import { uploadFile } from '@/next/commands';
import type { ComposerAttachment } from '@/next/features/composer/types';
import type { TAttachKind } from '@/next/features/composer/plus-menu';
import type { AttachmentRef, MachineId } from '@/next/protocol/v2';
import { draftsStore, setDraft, type DraftKey } from '@/next/stores/drafts';
import { t } from '@/next/i18n';

interface ILocal {
  id: string;
  name: string;
  kind: 'image' | 'file';
  status: 'uploading' | 'error';
  error: string | null;
}

const ACCEPT: Record<TAttachKind, string> = { photo: 'image/*', camera: 'image/*', file: '' };

const pick = (kind: TAttachKind): Promise<File[]> =>
  new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = kind !== 'camera';
    if (ACCEPT[kind]) input.accept = ACCEPT[kind];
    if (kind === 'camera') input.setAttribute('capture', 'environment');
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });

let seq = 0;

export interface IUploads {
  attachments: ComposerAttachment[];
  /** The uploaded files, for the message. */
  ready: AttachmentRef[];
  uploading: boolean;
  onAttach: (kind: TAttachKind) => void;
  /** Files dropped on the field or pasted into it. */
  onFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  /** Forgets the local rows (after the message went). */
  reset: () => void;
}

export function useUploads(machine: MachineId | null, key: DraftKey, draftFiles: AttachmentRef[]): IUploads {
  const [local, setLocal] = useState<ILocal[]>([]);
  const controllers = useRef(new Map<string, AbortController>());

  const onFiles = useCallback(
    (files: File[]) => {
      if (!machine) return;
      for (const file of files) {
        const id = `up-${(seq += 1)}`;
        const abort = new AbortController();
        controllers.current.set(id, abort);
        const row: ILocal = {
          id,
          name: file.name,
          kind: file.type.startsWith('image/') ? 'image' : 'file',
          status: 'uploading',
          error: null,
        };
        setLocal((rows) => [...rows, row]);
        void uploadFile(machine, file, () => {}, abort.signal).then((outcome) => {
          controllers.current.delete(id);
          if (outcome.ok) {
            setLocal((rows) => rows.filter((r) => r.id !== id));
            const have = draftsStore.get(key) ?? { text: '', attachments: [] };
            setDraft(key, { ...have, attachments: [...have.attachments, outcome.ref] });
          } else if (outcome.code !== 'aborted') {
            const error = t(
              outcome.code === 'network' || outcome.code === 'http'
                ? `next.failure.${outcome.code}`
                : `next.refuse.${outcome.code}`,
            );
            setLocal((rows) => rows.map((r) => (r.id === id ? { ...r, status: 'error', error } : r)));
          }
        });
      }
    },
    [machine, key],
  );

  const onAttach = useCallback((kind: TAttachKind) => void pick(kind).then(onFiles), [onFiles]);

  const onRemove = useCallback(
    (id: string) => {
      controllers.current.get(id)?.abort();
      controllers.current.delete(id);
      setLocal((rows) => rows.filter((r) => r.id !== id));
      const have = draftsStore.get(key);
      if (have?.attachments.some((a) => a.id === id)) {
        setDraft(key, { ...have, attachments: have.attachments.filter((a) => a.id !== id) });
      }
    },
    [key],
  );

  const reset = useCallback(() => setLocal([]), []);

  const attachments: ComposerAttachment[] = [
    ...draftFiles.map((a): ComposerAttachment => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      status: 'ready',
      error: null,
    })),
    ...local.map((r): ComposerAttachment => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      status: r.status,
      error: r.error,
    })),
  ];
  return {
    attachments,
    ready: draftFiles,
    uploading: local.some((r) => r.status === 'uploading'),
    onAttach,
    onFiles,
    onRemove,
    reset,
  };
}
