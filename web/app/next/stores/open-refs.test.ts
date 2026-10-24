import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenTarget } from '@/next/protocol/v2';

const loadOpenRefs = vi.hoisted(() => vi.fn());
vi.mock('@/next/commands/pages', () => ({ loadOpenRefs }));

import {
  askOpenedRef,
  FAILED_RETRY_MS,
  GATHER_MS,
  MISSING_FRESH_MS,
  openedRefs,
  REFS_PER_REQUEST,
  resetOpenedRefs,
} from '@/next/stores/open-refs';

const scope = { machine: 'local', conv: 'tab-1' } as const;
const target: OpenTarget = { tab: 'gitlab', target: 'https://gitlab.example.com/g/p/-/merge_requests/80' };
const key = (ref: string) => ['local', 'tab-1', ref].join('\u0000');

const answer = (map: Record<string, OpenTarget | null>) => {
  loadOpenRefs.mockImplementation((_m: string, _c: string, refs: string[]) =>
    Promise.resolve({ ok: true, value: { refs: refs.map((ref) => ({ ref, open: map[ref] ?? null })) } }),
  );
};

beforeEach(() => {
  vi.useFakeTimers();
  loadOpenRefs.mockReset();
});
afterEach(() => {
  resetOpenedRefs();
  vi.useRealTimers();
});

describe('asking where merge requests open', () => {
  it('asks the chips that appear together in one request, and keeps the answers', async () => {
    answer({ 'harnessly !80': target });
    askOpenedRef(scope, 'harnessly !80');
    askOpenedRef(scope, '!999');
    askOpenedRef(scope, 'harnessly !80');
    expect(loadOpenRefs).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(loadOpenRefs).toHaveBeenCalledTimes(1);
    expect(loadOpenRefs).toHaveBeenCalledWith('local', 'tab-1', ['harnessly !80', '!999']);
    expect(openedRefs.get(key('harnessly !80'))?.open).toEqual(target);
    expect(openedRefs.get(key('!999'))?.open).toBeNull();

    askOpenedRef(scope, 'harnessly !80');
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(loadOpenRefs).toHaveBeenCalledTimes(1);
  });

  it('asks again for a ref that opened nothing once that answer is old', async () => {
    answer({});
    askOpenedRef(scope, '!5');
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    askOpenedRef(scope, '!5');
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(loadOpenRefs).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(MISSING_FRESH_MS);
    askOpenedRef(scope, '!5');
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(loadOpenRefs).toHaveBeenCalledTimes(2);
  });

  it('splits a long list into requests the runtime takes, and does not repeat a failed one at once', async () => {
    answer({});
    for (let i = 1; i <= REFS_PER_REQUEST + 3; i++) askOpenedRef(scope, `!${i}`);
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(loadOpenRefs.mock.calls.map((c) => (c[2] as string[]).length)).toEqual([REFS_PER_REQUEST, 3]);

    loadOpenRefs.mockReset();
    loadOpenRefs.mockResolvedValue({ r: 'failed', code: 'network', status: null });
    askOpenedRef(scope, '!900');
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    askOpenedRef(scope, '!900');
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(loadOpenRefs).toHaveBeenCalledTimes(1);
    expect(openedRefs.get(key('!900'))).toBeUndefined();
    await vi.advanceTimersByTimeAsync(FAILED_RETRY_MS);
    askOpenedRef(scope, '!900');
    await vi.advanceTimersByTimeAsync(GATHER_MS);
    expect(loadOpenRefs).toHaveBeenCalledTimes(2);
  });
});
