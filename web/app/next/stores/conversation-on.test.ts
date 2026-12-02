// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { resetCore } from '@/next/core/testing/reset';
import { setScheduler } from '@/next/core/store';
import { conversationsStore, useConversationOn } from '@/next/stores/conversations';
import type { ConvId, Conversation } from '@/next/protocol/v2';

const conv = (lastActivityAt: number, model: string): Conversation =>
  ({ id: 'a', machineId: 'm', lastActivityAt, model: { id: model } }) as unknown as Conversation;

const modelOf = (c: Conversation) => c.model;

beforeEach(() => {
  resetCore();
  setScheduler('sync');
});

// HRN-1875: a step of the agent brings the record anew; a reader of its model is not drawn again for it.
it('draws again only when what the reader takes of the record changed', () => {
  conversationsStore.set('a' as ConvId, conv(1, 'x'));
  let renders = 0;
  const { result } = renderHook(() => {
    renders++;
    return useConversationOn('a' as ConvId, modelOf);
  });
  const first = renders;
  act(() => conversationsStore.set('a' as ConvId, conv(2, 'x')));
  expect(renders).toBe(first);
  expect(result.current?.lastActivityAt).toBe(1);
  act(() => conversationsStore.set('a' as ConvId, conv(3, 'y')));
  expect(renders).toBe(first + 1);
  expect(result.current?.lastActivityAt).toBe(3);
});
