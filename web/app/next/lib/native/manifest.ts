// The server's word on the desktop shells (HRN-1896). It ships with this page, so a deploy of the server changes it and no
// shell is released: this is the shells' feature flag.
import type { NativeEvent, NativeMethod } from './schema.gen';

export interface INativeManifest {
  /** The oldest shell of each kind (tauri) this page works with; an older one is asked to update. */
  minShell: Readonly<Record<string, string>>;
  /** Methods and events the page leaves alone even where a shell has them: the switch for one that misbehaves. */
  disabled: readonly (NativeMethod | NativeEvent)[];
}

export const NATIVE_MANIFEST: INativeManifest = {
  minShell: { tauri: '0.1.0' },
  disabled: [
    'app.connect',
    'browser.pane.open',
    'browser.pane.act',
    'browser.helper.status',
    'browser.helper.enable',
    'browser.helper.send',
    'browser.helper',
  ],
};
