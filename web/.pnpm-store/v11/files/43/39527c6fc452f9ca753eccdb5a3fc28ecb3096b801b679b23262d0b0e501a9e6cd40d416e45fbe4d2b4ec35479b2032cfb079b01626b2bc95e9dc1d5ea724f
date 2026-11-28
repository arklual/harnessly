import { DependencyList, ReactNode, RefCallback } from "react";
type FormTags = 'input' | 'textarea' | 'select' | 'INPUT' | 'TEXTAREA' | 'SELECT' | 'searchbox' | 'slider' | 'spinbutton' | 'menuitem' | 'menuitemcheckbox' | 'menuitemradio' | 'option' | 'radio' | 'textbox';
type Keys = string | readonly string[];
type Scopes = string | readonly string[];
type EventListenerOptions = {
  capture?: boolean;
  once?: boolean;
  passive?: boolean;
  signal?: AbortSignal;
} | boolean;
type KeyboardModifiers = {
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  mod?: boolean;
  useKey?: boolean;
};
type Hotkey = KeyboardModifiers & {
  keys?: readonly string[];
  scopes?: Scopes;
  description?: string;
  isSequence?: boolean;
  hotkey: string;
  metadata?: Record<string, unknown>;
};
type HotkeysEvent = Hotkey;
type HotkeyCallback = (keyboardEvent: KeyboardEvent, hotkeysEvent: HotkeysEvent) => void;
type Trigger = boolean | ((keyboardEvent: KeyboardEvent, hotkeysEvent: HotkeysEvent) => boolean);
type Options = {
  enabled?: Trigger;
  enableOnFormTags?: readonly FormTags[] | boolean;
  enableOnContentEditable?: boolean;
  ignoreEventWhen?: (e: KeyboardEvent) => boolean;
  splitKey?: string;
  delimiter?: string;
  scopes?: Scopes;
  keyup?: boolean;
  keydown?: boolean;
  preventDefault?: Trigger;
  description?: string;
  document?: Document;
  ignoreModifiers?: boolean;
  eventListenerOptions?: EventListenerOptions;
  useKey?: boolean;
  sequenceTimeoutMs?: number;
  sequenceSplitKey?: string;
  metadata?: Record<string, unknown>;
};
type OptionsOrDependencyArray = Options | DependencyList;
declare function useHotkeys<T extends HTMLElement>(keys: Keys, callback: HotkeyCallback, options?: OptionsOrDependencyArray, dependencies?: OptionsOrDependencyArray): RefCallback<T | null>;
type HotkeysContextType = {
  hotkeys: ReadonlyArray<Hotkey>;
  activeScopes: string[];
  toggleScope: (scope: string) => void;
  enableScope: (scope: string) => void;
  disableScope: (scope: string) => void;
};
export declare const useHotkeysContext: () => HotkeysContextType;
interface Props {
  initiallyActiveScopes?: string[];
  children: ReactNode;
}
export declare const HotkeysProvider: ({ initiallyActiveScopes, children }: Props) => import("react").JSX.Element;
export declare function isHotkeyPressed(key: string | readonly string[], delimiter?: string): boolean;
declare function useRecordHotkeys(useKey?: boolean, blacklist?: string[]): readonly [Set<string>, {
  readonly start: () => void;
  readonly stop: () => void;
  readonly resetKeys: () => void;
  readonly isRecording: boolean;
}];
export { type HotkeyCallback, type Keys, type Options, useHotkeys, useRecordHotkeys };