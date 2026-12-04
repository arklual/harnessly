import { describe, expect, it, vi } from 'vitest';
import type { INativeShell } from './native';
import { connectNativePush } from './push';

const shell = (names: string[], token: unknown = { env: 'production', token: 'ab'.repeat(32) }) => {
  let tap: ((p: unknown) => void) | undefined;
  const native = {
    protocol: 2,
    shell: { kind: 'tauri', version: '0.2.0', os: 'ios', arch: 'aarch64' },
    outdated: false,
    has: (n: string) => names.includes(n),
    call: vi.fn(async () => token),
    on: vi.fn((_e: string, cb: (p: unknown) => void) => {
      tap = cb;
      return () => (tap = undefined);
    }),
  } as unknown as INativeShell;
  return { native, tap: (p: unknown) => tap?.(p) };
};

describe('connectNativePush', () => {
  it('registers the APNs token of the iOS app and opens the chat of a tapped push', async () => {
    const save = vi.fn(async () => true);
    const open = vi.fn();
    const { native, tap } = shell(['push.token', 'push.open']);
    const stop = connectNativePush(native, { save, open });
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith({ env: 'production', token: 'ab'.repeat(32) }));
    tap({ tabId: 'tab-7', machine: 'm-1', kind: 'done' });
    expect(open).toHaveBeenCalledWith('tab-7', 'm-1');
    tap({ kind: 'done' });
    expect(open).toHaveBeenCalledTimes(1);
    stop();
  });

  it('saves nothing when the person refused notifications, and leaves a desktop shell alone', async () => {
    const save = vi.fn(async () => true);
    const refused = shell(['push.token', 'push.open'], null);
    connectNativePush(refused.native, { save, open: vi.fn() });
    await Promise.resolve();
    await Promise.resolve();
    expect(save).not.toHaveBeenCalled();

    const desktop = shell(['notify.show']);
    connectNativePush(desktop.native, { save, open: vi.fn() });
    expect(desktop.native.call).not.toHaveBeenCalled();
    expect(desktop.native.on).not.toHaveBeenCalled();
    expect(connectNativePush(undefined, { save, open: vi.fn() })).toBeTypeOf('function');
  });
});
