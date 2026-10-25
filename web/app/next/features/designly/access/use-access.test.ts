// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACCESS, useProjectAccess } from '@/next/features/designly/access/use-access';
import { DEFAULT_SETTINGS, meStore } from '@/next/stores/me';

const fetchAccess = vi.hoisted(() => vi.fn());
vi.mock('@/next/features/designly/access/api', () => ({ fetchAccess }));

const person = (email: string | null) =>
  meStore.set({ k: 'ready', me: { email, name: null, settings: DEFAULT_SETTINGS, rev: 1 } });

describe('useProjectAccess', () => {
  afterEach(() => {
    fetchAccess.mockReset();
    meStore.set({ k: 'loading' });
  });

  it('does not ask a runtime with no account: it has no gateway', () => {
    person(null);
    const { result } = renderHook(() => useProjectAccess('afisha'));
    expect(result.current.state).toEqual({ k: ACCESS.absent });
    expect(fetchAccess).not.toHaveBeenCalled();
  });

  it('asks the gateway for a signed-in person', async () => {
    person('ann@example.com');
    fetchAccess.mockResolvedValue(null);
    const { result } = renderHook(() => useProjectAccess('afisha'));
    await waitFor(() => expect(result.current.state).toEqual({ k: ACCESS.absent }));
    expect(fetchAccess).toHaveBeenCalledWith('afisha', expect.any(AbortSignal));
  });
});
