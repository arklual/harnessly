import { describe, expect, it, vi } from 'vitest';

import { BridgeError, targetAllowed } from '@/next/features/app-views/bridge';
import { connectBuiltin } from '@/next/features/app-views/builtin-app';

// A builtin app (HRN-808) reaches the host through the bridge in the page's own process: the same methods, the rights
// of its manifest, the same refusals.
describe('connectBuiltin', () => {
  it('sends to the chat through ui/message, under the right its manifest has', async () => {
    const chatSend = vi.fn(async () => undefined);
    const onCall = vi.fn();
    const hl = connectBuiltin('harnessly.sinopia', { handlers: { chatSend }, onCall });
    await hl.chat.send('Shorten this');
    expect(chatSend).toHaveBeenCalledWith('Shorten this');
    expect(onCall).toHaveBeenCalledWith(
      expect.objectContaining({ method: 'ui/message', permission: 'chat.prompt', ok: true }),
    );
  });

  it('refuses what the manifest gives no right to, as a frame is refused', async () => {
    const storage = vi.fn(async () => ({ value: 1, version: 1 }));
    const hl = connectBuiltin('harnessly.sinopia', { handlers: { storage } });
    const got = hl.call('harnessly/storage.get', { scope: 'chat', key: 'k' });
    await expect(got).rejects.toBeInstanceOf(BridgeError);
    await expect(got).rejects.toMatchObject({ code: 'permission_denied' });
    expect(storage).not.toHaveBeenCalled();
  });

  it('refuses a method the host does not do here, and an unknown one', async () => {
    const hl = connectBuiltin('harnessly.sinopia', { handlers: {} });
    await expect(hl.chat.send('x')).rejects.toMatchObject({ code: 'host_unavailable' });
    await expect(hl.call('harnessly/nope')).rejects.toBeInstanceOf(BridgeError);
  });

  it('a handler’s refusal comes back to the app', async () => {
    const hl = connectBuiltin('harnessly.sinopia', {
      handlers: {
        chatSend: async () => {
          throw new BridgeError('host_unavailable', 'the document has no chat');
        },
      },
    });
    await expect(hl.chat.send('x')).rejects.toMatchObject({ message: 'the document has no chat' });
  });

  it('is only for the host’s own apps', () => {
    expect(() => connectBuiltin('acme.other' as never, { handlers: {} })).toThrow();
  });
});

// The older targets of Sinopia are aliases of its screen: sinopia.* still covers every document kind.
describe('targetAllowed with the aliases of the builtin apps', () => {
  it('reads sinopia.* as the wildcard of Sinopia’s aliases', () => {
    expect(targetAllowed(['sinopia.*'], 'sinopia.slides')).toBe(true);
    expect(targetAllowed(['sinopia.slides'], 'sinopia.slides')).toBe(true);
    expect(targetAllowed(['sinopia.site'], 'sinopia.slides')).toBe(false);
    expect(targetAllowed(['sinopia.*'], 'pane')).toBe(false);
    expect(targetAllowed(['pane'], 'pane')).toBe(true);
  });
});
