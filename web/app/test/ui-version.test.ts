import { afterEach, describe, expect, it, vi } from 'vitest';
import useConfigStore, { UI_VERSION } from '@/hooks/use-config-store';

const fetchAnswering = (status: number) =>
  vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify(status === 200 ? { ok: true } : {}), { status }),
  );

describe('the interface choice', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    useConfigStore.setState({ uiVersion: UI_VERSION.legacy });
  });

  it('reads the saved choice and keeps the current interface for a missing or unknown one', () => {
    useConfigStore.getState().hydrate({ uiVersion: 'next' });
    expect(useConfigStore.getState().uiVersion).toBe(UI_VERSION.next);
    useConfigStore.getState().hydrate({});
    expect(useConfigStore.getState().uiVersion).toBe(UI_VERSION.legacy);
    useConfigStore.getState().hydrate({ uiVersion: 'beta' });
    expect(useConfigStore.getState().uiVersion).toBe(UI_VERSION.legacy);
  });

  it('switches once the runtime has saved the choice', async () => {
    const fetch = fetchAnswering(200);
    vi.stubGlobal('fetch', fetch);
    await useConfigStore.getState().setUiVersion(UI_VERSION.next);
    expect(useConfigStore.getState().uiVersion).toBe(UI_VERSION.next);
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/config$/);
    expect(init?.method).toBe('PATCH');
    expect(JSON.parse(String(init?.body))).toEqual({ uiVersion: 'next' });
  });

  it('stays where it was when the runtime refuses the choice', async () => {
    vi.stubGlobal('fetch', fetchAnswering(400));
    await expect(useConfigStore.getState().setUiVersion(UI_VERSION.next)).rejects.toThrow();
    expect(useConfigStore.getState().uiVersion).toBe(UI_VERSION.legacy);
  });
});
