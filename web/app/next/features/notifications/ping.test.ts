// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showSystem, systemPermission, titleWithCount } from '@/next/features/notifications/ping';
import { nativeShell, resetNativeShell } from '@/next/lib/native/native';

describe("the tab's title", () => {
  it('counts the notices that wait, and drops the count at none', () => {
    expect(titleWithCount('harnessly', 2)).toBe('(2) harnessly');
    expect(titleWithCount('(2) harnessly', 3)).toBe('(3) harnessly');
    expect(titleWithCount('(3) harnessly', 0)).toBe('harnessly');
  });
});

describe('a notification in the desktop shell (HRN-1899)', () => {
  const page = window as { harnessly?: unknown };
  afterEach(() => {
    delete page.harnessly;
    resetNativeShell();
  });

  it('goes through the shell with its chat, and the shell answers for the permission', async () => {
    const call = vi.fn(async () => true);
    page.harnessly = {
      ready: async () => ({
        protocol: 2,
        shell: { kind: 'tauri', version: '9.9.9', os: 'macos', arch: 'aarch64' },
        methods: ['notify.show.v2'],
        events: ['notify.open'],
      }),
      call,
      on: () => () => {},
    };
    resetNativeShell();
    await nativeShell();
    expect(systemPermission()).toBe('granted');
    await showSystem({
      key: 'k',
      title: 'Fix the build',
      text: 'Done',
      url: '/c/tab-1',
      chat: 'tab-1',
      onClick: () => {},
    });
    expect(call).toHaveBeenCalledWith('notify.show.v2', {
      title: 'Fix the build',
      body: 'Done',
      chat: 'tab-1',
      url: '',
    });
    await showSystem({
      key: 'a',
      title: 'Access',
      text: 'asks',
      url: 'https://hub.example.com/d/1',
      onClick: () => {},
    });
    expect(call).toHaveBeenLastCalledWith('notify.show.v2', {
      title: 'Access',
      body: 'asks',
      chat: '',
      url: 'https://hub.example.com/d/1',
    });
  });
});
