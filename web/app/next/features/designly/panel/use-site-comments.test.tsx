// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MachineId } from '@/next/protocol/v2';
import type { ISiteComment } from '@/next/features/designly/panel/api';

const toast = vi.fn();
vi.mock('@/next/features/designly/sdk/toast', () => ({ toast }));
const fetchSiteComments = vi.fn<() => Promise<ISiteComment[]>>();
vi.mock('@/next/features/designly/panel/api', async (orig) => ({
  ...(await orig<typeof import('@/next/features/designly/panel/api')>()),
  readSiteComments: async () => ({ list: await fetchSiteComments(), sig: '' }),
}));

const { useSiteComments } = await import('@/next/features/designly/panel/use-site-comments');

const comment = (id: string, name: string, parent = ''): ISiteComment => ({
  id,
  board: 'b.html',
  parent,
  x: 1,
  y: 1,
  block: '',
  label: '',
  text: 'почему так',
  by: { name, email: `${name}@example.com` },
  byAgent: false,
  at: '2026-12-03T10:27:03Z',
  resolved: false,
  mentions: [],
  agent: false,
  reactions: [],
  drawing: null,
});

describe('useSiteComments', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.useRealTimers();
    toast.mockReset();
  });

  it('tells a comment a later read brings, not the ones the page opened with', async () => {
    fetchSiteComments.mockResolvedValueOnce([comment('c1', 'owner')]);
    renderHook(() => useSiteComments('m1' as MachineId, 'plan', null));
    await waitFor(() => expect(fetchSiteComments).toHaveBeenCalledTimes(1));
    expect(toast).not.toHaveBeenCalled();

    fetchSiteComments.mockResolvedValueOnce([comment('c1', 'owner'), comment('c2', 'roman')]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1));
    expect(String(toast.mock.calls[0]?.[0])).toContain('roman');

    // Nothing new: no second toast.
    fetchSiteComments.mockResolvedValueOnce([comment('c1', 'owner'), comment('c2', 'roman')]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
    expect(toast).toHaveBeenCalledTimes(1);
  });
});
