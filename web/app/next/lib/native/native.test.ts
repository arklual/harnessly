// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compareVersions, connectNative, nativeShell, resetNativeShell } from './native';
import { NATIVE_METHODS } from './schema.gen';

type Win = { harnessly?: unknown };

const bridge = (over: Partial<{ version: string; methods: string[]; events: string[] }> = {}) => {
  const call = vi.fn(async (method: string, params?: unknown) => ({ method, params }));
  const on = vi.fn((_event: string, cb: (p: unknown) => void) => {
    cb({ action: 'open' });
    return () => {};
  });
  return {
    call,
    on,
    ready: async () => ({
      protocol: 2,
      shell: { kind: 'tauri', version: over.version ?? '0.2.0', os: 'macos', arch: 'aarch64' },
      methods: over.methods ?? ['window.close', 'notify.show'],
      events: over.events ?? ['notify.action'],
    }),
  };
};

afterEach(() => {
  resetNativeShell();
  delete (globalThis as Win).harnessly;
});

describe('compareVersions', () => {
  it('compares dotted numbers, not strings', () => {
    expect(compareVersions('1.10.0', '1.9.3')).toBe(1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.0.9', '0.1')).toBe(-1);
    expect(compareVersions('1.2.3-beta', '1.2.3')).toBe(0);
  });
});

describe('connectNative', () => {
  it('is undefined without a bridge or with a broken one', async () => {
    expect(await connectNative(undefined)).toBeUndefined();
    expect(await connectNative({ ready: 1 })).toBeUndefined();
    expect(await connectNative({ ...bridge(), ready: () => Promise.reject(new Error('x')) })).toBeUndefined();
  });

  it('calls what the shell has and refuses the rest', async () => {
    const raw = bridge();
    const native = await connectNative(raw);
    expect(native?.has('window.close')).toBe(true);
    expect(native?.has('external.open')).toBe(false);
    await native?.call('notify.show', { title: 'a', body: 'b' });
    expect(raw.call).toHaveBeenCalledWith('notify.show', { title: 'a', body: 'b' });
    await expect(native?.call('external.open', { url: 'https://x' })).rejects.toThrow('external.open');
    expect(raw.call).toHaveBeenCalledTimes(1);
  });

  it('turns off what the manifest disables, for methods and events', async () => {
    const raw = bridge();
    const native = await connectNative(raw, { minShell: {}, disabled: ['window.close', 'notify.action'] });
    expect(native?.has('window.close')).toBe(false);
    const cb = vi.fn();
    native?.on('notify.action', cb);
    expect(raw.on).not.toHaveBeenCalled();
    expect(cb).not.toHaveBeenCalled();
  });

  it('keeps the retired browser controls off even when an older shell advertises them', async () => {
    const raw = bridge({ methods: [...NATIVE_METHODS], events: ['browser.helper', 'browser.pane'] });
    const native = await connectNative(raw);
    expect(native?.has('app.connect')).toBe(false);
    expect(native?.has('browser.helper.status')).toBe(false);
    expect(native?.has('browser.helper.enable')).toBe(false);
    await expect(native?.call('browser.helper.send', { message: '{}' })).rejects.toThrow(
      'browser.helper.send',
    );
    await expect(
      native?.call('browser.pane.act', { tab: 'pane', message: {}, timeoutMs: 1 }),
    ).rejects.toThrow('browser.pane.act');
    expect(native?.has('browser.pane.open')).toBe(false);
    expect(native?.has('browser.pane.open.v2')).toBe(true);
    native?.on('browser.helper', vi.fn());
    expect(raw.on).not.toHaveBeenCalled();
    expect(raw.call).not.toHaveBeenCalled();
  });

  it('follows an event the shell sends', async () => {
    const cb = vi.fn();
    (await connectNative(bridge()))?.on('notify.action', cb);
    expect(cb).toHaveBeenCalledWith({ action: 'open' });
  });

  it('says a shell older than minShell of its kind is outdated', async () => {
    const manifest = { minShell: { tauri: '0.3.0' }, disabled: [] };
    expect((await connectNative(bridge({ version: '0.2.9' }), manifest))?.outdated).toBe(true);
    expect((await connectNative(bridge({ version: '0.3.0' }), manifest))?.outdated).toBe(false);
    expect((await connectNative(bridge(), { minShell: { other: '9.0.0' }, disabled: [] }))?.outdated).toBe(
      false,
    );
  });
});

describe('nativeShell', () => {
  it('reads the bridge of the window once per page', async () => {
    const raw = bridge();
    const ready = vi.spyOn(raw, 'ready');
    (globalThis as Win).harnessly = raw;
    const [a, b] = await Promise.all([nativeShell(), nativeShell()]);
    expect(a).toBe(b);
    expect(a?.shell.kind).toBe('tauri');
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('is undefined in a browser', async () => {
    expect(await nativeShell()).toBeUndefined();
  });
});

describe('schema', () => {
  it('names the methods the shells implement', () => {
    expect(NATIVE_METHODS).toContain('window.close');
    expect(NATIVE_METHODS).toContain('notify.show');
  });
});
