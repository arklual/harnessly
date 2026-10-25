// The extra model vendors (Kimi, GLM, Grok) as the Settings page and the first-run step draw them. A vendor has one or
// two presets (an address and its models, fixed by the runtime): the person picks a preset and gives its key. The key
// is never read back: a saved one shows as its last digits.
export const VENDORS = ['kimi', 'glm', 'grok'] as const;
export type Vendor = (typeof VENDORS)[number];

/** The presets of each vendor, the first being the one a new person is offered. */
export const PRESETS_OF = {
  kimi: ['kimi', 'kimi-code'],
  glm: ['glm', 'glm-cn'],
  grok: ['xai'],
} as const satisfies Record<Vendor, readonly string[]>;

export type PresetId = (typeof PRESETS_OF)[Vendor][number];

/** What the runtime says of one preset. `tail` is the end of the saved key, null while there is none. */
export interface IPresetState {
  id: PresetId;
  vendor: Vendor;
  configured: boolean;
  tail: string | null;
}

/** Why a check of the connection did not pass: the key was refused, the vendor did not answer, or it answered no. */
export const TEST_FAILURES = ['auth', 'network', 'rejected'] as const;
export type TestFailure = (typeof TEST_FAILURES)[number];

export type TestState =
  | { k: 'idle' }
  | { k: 'testing' }
  | { k: 'ok' }
  | { k: 'failed'; reason: TestFailure; message: string | null };

/** The ways a preset is changed from the page; each resolves with the reason when the machine did not take it. */
export interface IPresetActions {
  /** Saves the key; resolves null when taken. */
  onSave: (preset: PresetId, key: string) => Promise<string | null>;
  onRemove: (preset: PresetId) => Promise<string | null>;
  onTest: (preset: PresetId) => Promise<TestState>;
}

export const vendorOf = (preset: PresetId): Vendor => {
  const found = VENDORS.find((vendor) => (PRESETS_OF[vendor] as readonly string[]).includes(preset));
  if (!found) throw new Error(`unknown preset ${preset}`);
  return found;
};

/** The presets of a vendor in the order of PRESETS_OF, with the state the runtime gave (not connected where it gave none). */
export const presetsOfVendor = (vendor: Vendor, states: readonly IPresetState[]): IPresetState[] =>
  PRESETS_OF[vendor].map(
    (id) => states.find((s) => s.id === id) ?? { id, vendor, configured: false, tail: null },
  );

/** The preset a card opens on: the one that has a key, else the vendor's first. */
export const defaultPreset = (vendor: Vendor, states: readonly IPresetState[]): PresetId =>
  presetsOfVendor(vendor, states).find((s) => s.configured)?.id ?? PRESETS_OF[vendor][0];

/** A key as the field accepts it: trimmed, one line, no spaces inside. */
export const cleanKey = (raw: string): string => raw.trim();
export const isKeyShape = (key: string): boolean => key.length >= 8 && !/\s/.test(key);
