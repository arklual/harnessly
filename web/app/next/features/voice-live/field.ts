// The voice is a state of the field it was started from (HRN-1466, «Голос — в поле»): the field draws the wave on its
// text line and the ring by who has the floor, and what is typed while the voice is on goes to the voice. One voice at a
// time; the field knows it is its own by the element the voice's button stands in.
import { useSyncExternalStore, type RefObject } from 'react';
import type { THeadKind } from '@/next/features/voice-live/api';

export const FIELD_FLOOR = {
  listening: 'listening',
  starting: 'starting',
  thinking: 'thinking',
  speaking: 'speaking',
  muted: 'muted',
  failed: 'failed',
} as const;
export type TFieldFloor = (typeof FIELD_FLOOR)[keyof typeof FIELD_FLOOR];

export interface IVoiceField {
  /** The field (.hx-composer) the voice was started from. */
  host: HTMLElement;
  floor: TFieldFloor;
  /** Loudness of whoever speaks now, 0…1; null while nobody does. */
  level: (() => number) | null;
  /** What the person is saying now, as it is heard. */
  heard: string;
  /** What the voice is saying now, as it goes (the line of its reply). */
  said: string;
  /** Typed words go to the voice, which answers out loud. */
  typed: (text: string) => void;
  /** The voice agent's look (Settings). */
  head: THeadKind;
  /** The person spoke over the voice and it is silenced (barge.ts): the head shows «barged». */
  interrupted: boolean;
}

let current: IVoiceField | null = null;
const listeners = new Set<() => void>();

export const setVoiceField = (next: IVoiceField | null) => {
  current = next;
  for (const listen of listeners) listen();
};

const subscribe = (listen: () => void) => {
  listeners.add(listen);
  return () => listeners.delete(listen);
};

/** The voice of this field, null when it has none. */
export const useVoiceField = (root: RefObject<HTMLElement | null>): IVoiceField | null => {
  const field = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  return field && root.current && field.host === root.current ? field : null;
};

/** The event a field's voice listens to: ⌥ Space asked it to start. */
export const VOICE_START_EVENT = 'hx-voice-start';
let startAsked = false;

/** ⌥ Space: the field on screen starts its voice; a field that comes a moment later (a chat being opened) starts too. */
export const askVoiceStart = () => {
  startAsked = true;
  window.dispatchEvent(new Event(VOICE_START_EVENT));
  window.setTimeout(() => {
    startAsked = false;
  }, 4000);
};

/** True once after ⌥ Space asked: the field that takes it starts its voice. */
export const takeVoiceStart = (): boolean => {
  const asked = startAsked;
  startAsked = false;
  return asked;
};
