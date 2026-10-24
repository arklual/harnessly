// The composer's draft per conversation: text and the attachments already uploaded. Written to IndexedDB 300 ms
// after the last keystroke (and when the page is hidden), so a chat switch, a reload or a lost connection keeps it;
// the text also goes to the machine for the person's other devices (core/drafts-cloud).

import { createKeyedStore, flush, useKey } from '@/next/core/store';
import type { AttachmentRef, ConvId } from '@/next/protocol/v2';

export interface Draft {
  text: string;
  attachments: AttachmentRef[];
}

/** The key of a new chat's draft before it has a conversation. */
export const NEW_CHAT = 'new' as const;
/** The draft of a design that has no chat yet: its first message (bindings/design-conv.ts). */
export type DesignDraftKey = `design:${string}`;
export type DraftKey = ConvId | typeof NEW_CHAT | DesignDraftKey;

export const draftsStore = createKeyedStore<DraftKey, Draft>();

export const useDraft = (k: DraftKey | null): Draft | undefined => useKey(draftsStore, k);

/**
 * The field is controlled by this store, so a keystroke must reach it before the event ends: a frame later the field
 * would show the old text for a moment, and a key pressed in that moment (Enter right after a paste) would act on it.
 */
export function setDraft(k: DraftKey, d: Draft): void {
  if (d.text === '' && d.attachments.length === 0) draftsStore.delete(k);
  else draftsStore.set(k, d);
  flush();
}

export const clearDraft = (k: DraftKey): void => draftsStore.delete(k);

/** The field's text as it is now; '' for a field without a draft. */
export const draftText = (k: DraftKey): string => draftsStore.get(k)?.text ?? '';

/**
 * Only the text: the attachments are read when the write happens, so a write that comes late (the end of a dictation
 * after the person left the chat and added a file there) does not take them back.
 */
export function setDraftText(k: DraftKey, text: string): void {
  setDraft(k, { text, attachments: draftsStore.get(k)?.attachments ?? [] });
}
