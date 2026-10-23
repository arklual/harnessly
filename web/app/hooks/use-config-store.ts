// The person's settings the agents page reads: terminal font and line height, voice input, the interface shown.
// Stored by the runtime (GET/PATCH /api/config); the page keeps a copy and writes changes back.
import { create } from 'zustand';
import { appFetch } from '@/lib/app-path';
import { DEFAULT_VOICE_SETTINGS, mergeVoiceSettings, type IVoiceSettings } from '@/lib/voice-settings';

export const UI_VERSION = { legacy: 'legacy', next: 'next' } as const;
export type TUiVersion = (typeof UI_VERSION)[keyof typeof UI_VERSION];

export interface IConfigInitialData {
  fontSize?: string;
  lineHeight?: string;
  lineHeightCustom?: number;
  voiceSettings?: Partial<IVoiceSettings>;
  terminalTheme?: string;
  uiVersion?: string;
  [k: string]: unknown;
}

interface IConfigState {
  fontSize: string;
  lineHeight: string;
  lineHeightCustom: number;
  voiceSettings: IVoiceSettings;
  /** The interface the person chose; a config without one is on the current (legacy) interface. */
  uiVersion: TUiVersion;
  hydrate: (data: IConfigInitialData | null | undefined) => void;
  setVoiceSettings: (patch: Partial<IVoiceSettings>) => void;
  /** Saves the choice and only then swaps the interface, so a refused save leaves the page as it was. */
  setUiVersion: (version: TUiVersion) => Promise<void>;
}

const save = (body: Record<string, unknown>) =>
  void appFetch('/api/config', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {});

const useConfigStore = create<IConfigState>((set, get) => ({
  fontSize: 'normal',
  lineHeight: 'normal',
  lineHeightCustom: 1.1,
  voiceSettings: DEFAULT_VOICE_SETTINGS,
  uiVersion: UI_VERSION.legacy,
  hydrate: (data) => {
    if (!data) return;
    set({
      fontSize: typeof data.fontSize === 'string' ? data.fontSize : get().fontSize,
      lineHeight: typeof data.lineHeight === 'string' ? data.lineHeight : get().lineHeight,
      lineHeightCustom:
        typeof data.lineHeightCustom === 'number' ? data.lineHeightCustom : get().lineHeightCustom,
      voiceSettings: mergeVoiceSettings(DEFAULT_VOICE_SETTINGS, data.voiceSettings ?? {}),
      uiVersion: data.uiVersion === UI_VERSION.next ? UI_VERSION.next : UI_VERSION.legacy,
    });
  },
  setVoiceSettings: (patch) => {
    const next = mergeVoiceSettings(get().voiceSettings, patch);
    set({ voiceSettings: next });
    save({ voiceSettings: next });
  },
  setUiVersion: async (version) => {
    const res = await appFetch('/api/config', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uiVersion: version }),
    });
    if (!res.ok) throw new Error(`PATCH /api/config: ${res.status}`);
    set({ uiVersion: version });
  },
}));

export default useConfigStore;
