import { beforeEach, describe, expect, it, vi } from 'vitest';

const page = vi.hoisted(() => ({ getPage: vi.fn() }));
// The list is asked by a conditional GET; the fake answers both kinds of request.
vi.mock('@/next/core/net/http', () => ({ getPage: page.getPage, getPageIfChanged: page.getPage }));
vi.mock('@/next/core/net/machine', () => ({ gatewayPath: (p: string) => `/agents/api/x${p}` }));

import {
  asOffline,
  centralStore,
  forgetCentralList,
  isMachineOff,
  keepsHistory,
  movedKey,
  refreshCentral,
  remergeCentral,
} from '@/next/stores/central';
import { connectionStore } from '@/next/stores/connection';
import { conversationsStore, convsCachedStore, convsLoadedStore } from '@/next/stores/conversations';
import type { Conversation } from '@/next/protocol/v2';

const chat = (id: string, machineId: string, at: number) =>
  ({
    id,
    machineId,
    title: id,
    lastActivityAt: at,
    state: { k: 'idle' },
    queue: { count: 2, paused: null },
    gate: null,
  }) as unknown as Conversation;

const answer = (enabled: boolean, off: string[], conversations: Conversation[]) =>
  page.getPage.mockResolvedValue({
    ok: true,
    value: {
      enabled,
      machines: ['a', 'b'].map((id) => ({ id, name: id, state: off.includes(id) ? 'offline' : 'online' })),
      conversations,
    },
  });

describe('central history', () => {
  beforeEach(() => {
    page.getPage.mockReset();
    forgetCentralList();
    centralStore.set({ enabled: false, off: new Set(), moved: new Set(), names: new Map(), on: new Set() });
    for (const id of [...conversationsStore.keys()]) conversationsStore.delete(id);
    for (const m of [...connectionStore.keys()]) connectionStore.delete(m);
    for (const m of [...convsCachedStore.keys()]) convsCachedStore.delete(m);
    for (const m of [...convsLoadedStore.keys()]) convsLoadedStore.delete(m);
  });

  it('names the machines the person administers but keeps their chats out of the list (#57)', async () => {
    page.getPage.mockResolvedValue({
      ok: true,
      value: {
        enabled: true,
        machines: [{ id: 'mine', name: 'Mine', state: 'online' }],
        others: [{ id: 'theirs', name: 'Theirs', state: 'offline' }],
        conversations: [chat('tab-1', 'mine', 5)],
      },
    });
    await refreshCentral();
    const c = centralStore.get();
    expect([...c.on]).toEqual(['mine']);
    expect(c.names.get('theirs')).toBe('Theirs');
    expect(isMachineOff('theirs')).toBe(true);
    expect(keepsHistory('theirs')).toBe(false);
  });

  it('shows a chat of an off machine as stopped and not resumable', () => {
    const c = asOffline(chat('tab-1', 'a', 5));
    expect(c.state).toEqual({ k: 'stopped', since: 5, resumable: false });
    expect(c.queue.count).toBe(0);
  });

  it('puts the chats of off machines into the list, not those of a machine whose own list is here', async () => {
    connectionStore.set('b', { k: 'live' } as never);
    convsLoadedStore.set('b', true);
    answer(true, ['a'], [chat('tab-1', 'a', 5), chat('tab-2', 'b', 6)]);
    await refreshCentral();
    expect(conversationsStore.get('tab-1')?.state.k).toBe('stopped');
    expect(conversationsStore.get('tab-2')).toBeUndefined();
    expect(convsCachedStore.has('a')).toBe(true);
    expect(isMachineOff('a')).toBe(true);
    expect(isMachineOff('b')).toBe(false);
  });

  it('draws a machine the cluster still calls online from the copy until its own list comes (HRN-902)', async () => {
    connectionStore.set('b', { k: 'connecting' } as never);
    answer(true, [], [chat('tab-2', 'b', 6)]);
    await refreshCentral();
    // As the copy has it, not stopped: the machine may only be starting.
    expect(conversationsStore.get('tab-2')?.state.k).toBe('idle');
    expect(convsCachedStore.has('b')).toBe(true);
    expect(isMachineOff('b')).toBe(false);
  });

  it('draws at rev 0, so the machine word replaces the copy whatever rev it kept', async () => {
    connectionStore.set('b', { k: 'connecting' } as never);
    answer(
      true,
      [],
      [{ ...chat('tab-2', 'b', 6), rev: 99, state: { k: 'working' } } as unknown as Conversation],
    );
    await refreshCentral();
    expect(conversationsStore.get('tab-2')?.rev).toBe(0);
    expect(conversationsStore.get('tab-2')?.state.k).toBe('working');
  });

  it('leaves a machine with a live link to itself', async () => {
    connectionStore.set('a', { k: 'live' } as never);
    convsLoadedStore.set('a', true);
    answer(true, ['a'], [chat('tab-1', 'a', 5)]);
    await refreshCentral();
    expect(conversationsStore.get('tab-1')).toBeUndefined();
    expect(isMachineOff('a')).toBe(false);
  });

  it('does nothing while the copy is off for the person', async () => {
    answer(false, ['a'], [chat('tab-1', 'a', 5)]);
    await refreshCentral();
    expect(conversationsStore.get('tab-1')).toBeUndefined();
    expect(isMachineOff('a')).toBe(false);
  });

  it('knows the chats continued elsewhere and the machines by name', async () => {
    page.getPage.mockResolvedValue({
      ok: true,
      value: {
        enabled: true,
        machines: [{ id: 'a', name: 'Ромина ВМ', state: 'offline' }],
        conversations: [],
        moved: [{ machineId: 'a', convId: 'tab-1', toMachineId: 'b', toConvId: 'tab-9' }],
      },
    });
    await refreshCentral();
    expect(centralStore.get().moved.has(movedKey('a', 'tab-1'))).toBe(true);
    expect(centralStore.get().names.get('a')).toBe('Ромина ВМ');
    expect([...centralStore.get().on]).toEqual(['a']);
  });

  it('reads an older gateway without the moves', async () => {
    answer(true, [], []);
    await refreshCentral();
    expect(centralStore.get().moved.size).toBe(0);
  });

  it('keeps the page state when the gateway fails', async () => {
    page.getPage.mockResolvedValue({ r: 'failed', code: 'network', status: null });
    await refreshCentral();
    expect(centralStore.get().enabled).toBe(false);
  });

  it('reads the history of every machine the copy keeps, on or off (HRN-879)', async () => {
    connectionStore.set('a', { k: 'stale' } as never);
    connectionStore.set('b', { k: 'live' } as never);
    answer(true, [], []);
    await refreshCentral();
    // The cluster still calls both online: the copy is read all the same, the machine only for what it lacks.
    expect(keepsHistory('a')).toBe(true);
    expect(keepsHistory('b')).toBe(true);
    expect(keepsHistory('c')).toBe(false);
    expect(keepsHistory(null)).toBe(false);
    expect(isMachineOff('a')).toBe(false);
  });

  it('reads nothing from the copy while it is off for the person', async () => {
    answer(false, [], []);
    await refreshCentral();
    expect(keepsHistory('a')).toBe(false);
  });

  it('names the list it holds and applies nothing when the cluster says it has not changed', async () => {
    page.getPage.mockResolvedValue({
      ok: true,
      tag: 'W/"v1"',
      value: {
        enabled: true,
        machines: [{ id: 'a', name: 'a', state: 'offline' }],
        conversations: [chat('tab-1', 'a', 5)],
      },
    });
    await refreshCentral();
    expect(page.getPage.mock.calls[0]?.[3]).toBeNull();
    expect(conversationsStore.get('tab-1')?.state.k).toBe('stopped');

    // The page changes the chat; an unchanged list does not put the copy back over it.
    conversationsStore.delete('tab-1');
    page.getPage.mockResolvedValue({ same: true });
    await refreshCentral();
    expect(page.getPage.mock.calls[1]?.[3]).toBe('W/"v1"');
    expect(conversationsStore.has('tab-1')).toBe(false);

    // A link that changed asks for the held list to be merged anew.
    await refreshCentral(true);
    expect(conversationsStore.get('tab-1')?.state.k).toBe('stopped');
  });

  it('draws the list again over stores that were emptied after it came', async () => {
    // No tag: the list is drawn again whether the cluster names its lists or not.
    answer(true, ['a'], [chat('tab-1', 'a', 5)]);
    await refreshCentral();
    expect(conversationsStore.get('tab-1')?.state.k).toBe('stopped');

    // me names the person on a device that kept nothing of them: the stores are emptied.
    conversationsStore.delete('tab-1');
    convsCachedStore.delete('a');
    remergeCentral();
    expect(conversationsStore.get('tab-1')?.state.k).toBe('stopped');
    expect(convsCachedStore.has('a')).toBe(true);
    expect(page.getPage).toHaveBeenCalledTimes(1);
  });

  it('draws nothing again once the list is forgotten', async () => {
    answer(true, ['a'], [chat('tab-1', 'a', 5)]);
    await refreshCentral();
    conversationsStore.delete('tab-1');
    forgetCentralList();
    remergeCentral();
    expect(conversationsStore.has('tab-1')).toBe(false);
  });

  it('asks for the whole list again after an answer without a tag', async () => {
    const value = { enabled: true, machines: [], conversations: [] };
    page.getPage.mockResolvedValue({ ok: true, tag: 'W/"v1"', value });
    await refreshCentral();
    page.getPage.mockResolvedValue({ ok: true, tag: null, value });
    await refreshCentral();
    await refreshCentral();
    expect(page.getPage.mock.calls.map((c) => c[3])).toEqual([null, 'W/"v1"', null]);
  });
});
