// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('@/next/commands', () => ({ createConversation: create }));

import {
  bindDesignConv,
  creatingStore,
  designBindingStore,
  resetDesignConvs,
  startDesignConv,
  useDesignConv,
} from '@/next/bindings/design-conv';
import { setScheduler } from '@/next/core/store';
import { DESIGN_CONV, designKey } from '@/next/features/designly/design-conv';
import type { Conversation, MachineId } from '@/next/protocol/v2';
import { conversationsStore, convsLoadedStore } from '@/next/stores/conversations';

const M = 'm-design' as MachineId;
const DIR = '/lib/abc';
const KEY = designKey(M, 'abc');

const conv = (id: string, lastActivityAt: number, cwd = DIR) =>
  ({ id, machineId: M, cwd, lastActivityAt, pinned: false }) as unknown as Conversation;

const putList = (list: Conversation[]) =>
  act(() => {
    for (const c of list) conversationsStore.set(c.id as Conversation['id'], c);
    convsLoadedStore.set(M, true);
  });

/** A create that answers when the test says so. */
const pendingCreate = () => {
  let finish: (id: string | null) => void = () => {};
  const conversation = new Promise<string | null>((resolve) => {
    finish = resolve;
  });
  const done = conversation.then((id) =>
    id ? { k: 'done' } : { k: 'failed', failure: { r: 'refused', code: 'internal' } },
  );
  create.mockReturnValueOnce({ firstClientId: 'c-1', conversation, done });
  return finish;
};

beforeEach(() => {
  setScheduler('sync');
  localStorage.clear();
  resetDesignConvs();
  create.mockReset();
});
afterEach(() => {
  cleanup();
  for (const k of [...conversationsStore.keys()]) conversationsStore.delete(k);
  convsLoadedStore.delete(M);
  setScheduler('frame');
});

describe("the design's chat", () => {
  it('keeps the same chat when the list is read again and another chat of the folder moves', () => {
    putList([conv('tab-a', 30), conv('tab-b', 10)]);
    const { result } = renderHook(() => useDesignConv(M, 'abc', DIR));
    expect(result.current).toMatchObject({ k: DESIGN_CONV.conv, id: 'tab-a' });
    expect(designBindingStore.get(KEY)).toEqual({ id: 'tab-a', fresh: false });
    putList([conv('tab-b', 99)]);
    expect(result.current).toMatchObject({ k: DESIGN_CONV.conv, id: 'tab-a' });
  });

  it('opens on the bound chat from the browser before the machine has answered', () => {
    localStorage.setItem('hx-next-design-convs', JSON.stringify({ [KEY]: 'tab-kept' }));
    const { result } = renderHook(() => useDesignConv(M, 'abc', null));
    expect(result.current).toMatchObject({ k: DESIGN_CONV.conv, id: 'tab-kept' });
  });

  it('makes exactly one chat for the first message, however many times it is sent', async () => {
    putList([]);
    const finish = pendingCreate();
    const first = {
      machine: M,
      key: KEY,
      dir: DIR,
      choice: null,
      text: 'hi',
      attachments: [],
      onRefused: vi.fn(),
    };
    expect(startDesignConv(first)).toBe('c-1');
    expect(startDesignConv(first)).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][1]).toMatchObject({ where: { cwd: DIR }, first: { text: 'hi' } });

    const { result } = renderHook(() => useDesignConv(M, 'abc', DIR));
    expect(result.current).toEqual({ k: DESIGN_CONV.none });
    await act(async () => finish('tab-new'));
    expect(creatingStore.get(KEY)).toEqual({ clientId: 'c-1', conv: 'tab-new' });
    // The machine's list has not got it yet: still the same chat, not none and not another one.
    expect(result.current).toMatchObject({ k: DESIGN_CONV.conv, id: 'tab-new' });
    putList([conv('tab-old', 1), conv('tab-new', 2)]);
    expect(result.current).toMatchObject({ k: DESIGN_CONV.conv, id: 'tab-new' });
    expect(designBindingStore.get(KEY)).toEqual({ id: 'tab-new', fresh: false });
  });

  it('gives the words back and binds nothing when the machine refuses the chat', async () => {
    const finish = pendingCreate();
    const onRefused = vi.fn();
    startDesignConv({ machine: M, key: KEY, dir: DIR, choice: null, text: 'hi', attachments: [], onRefused });
    await act(async () => finish(null));
    expect(onRefused).toHaveBeenCalledWith('hi');
    expect(creatingStore.has(KEY)).toBe(false);
    expect(designBindingStore.has(KEY)).toBe(false);
  });

  it('forgets a binding only on purpose', () => {
    bindDesignConv(KEY, { id: 'tab-a', fresh: false });
    expect(JSON.parse(localStorage.getItem('hx-next-design-convs') ?? '{}')).toEqual({ [KEY]: 'tab-a' });
    bindDesignConv(KEY, null);
    expect(designBindingStore.has(KEY)).toBe(false);
  });
});
