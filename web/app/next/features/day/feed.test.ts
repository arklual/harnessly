import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION,
  actOnItem,
  FeedError,
  isLogin,
  loadCard,
  loadDay,
  loginUrl,
  sameItem,
  webUrl,
} from '@/next/features/day/feed';

const FEED = 'https://example.com/day/';

const answer = (status: number, body: string) =>
  vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': 'application/json' } }));

afterEach(() => vi.unstubAllGlobals());

describe('the feed of the day', () => {
  it('asks for the day with the cookies of the person', async () => {
    const fetched = answer(200, '{"calendar":{"from":"a","to":"b"}}');
    vi.stubGlobal('fetch', fetched);
    expect(await loadDay(FEED)).toEqual({ calendar: { from: 'a', to: 'b' } });
    expect(fetched).toHaveBeenCalledWith(FEED, { credentials: 'include' });
  });

  it('asks for one thing under the feed, whatever its id', async () => {
    const fetched = answer(200, '{"itemId":"a/b","title":"T"}');
    vi.stubGlobal('fetch', fetched);
    await loadCard(FEED, 'a/b');
    expect(fetched).toHaveBeenCalledWith('https://example.com/day/items/a%2Fb', { credentials: 'include' });
  });

  it('writes what the person decided as a request only a page can make', async () => {
    const fetched = answer(200, '');
    vi.stubGlobal('fetch', fetched);
    expect(await actOnItem(FEED, 7, ACTION.ask, { say: 'shorter' })).toEqual({});
    expect(fetched).toHaveBeenCalledWith('https://example.com/day/items/7/ask', {
      credentials: 'include',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'harnessly' },
      body: '{"say":"shorter"}',
    });
  });

  it('tells a missing sign-in from any other refusal', async () => {
    vi.stubGlobal('fetch', answer(401, 'sign in'));
    const refused = await loadDay(FEED).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(FeedError);
    expect(isLogin(refused)).toBe(true);
    vi.stubGlobal('fetch', answer(500, 'broken'));
    expect(isLogin(await loadDay(FEED).catch((e: unknown) => e))).toBe(false);
    expect(isLogin(new Error('offline'))).toBe(false);
  });

  it('signs in on the site of the feed, in a window', () => {
    expect(loginUrl('https://example.com:8443/day?x=1')).toBe('https://example.com:8443/auth/login?popup=1');
  });

  it('keeps only web addresses of what the feed names', () => {
    expect(webUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(webUrl('http://example.com/a')).toBe('http://example.com/a');
    expect(webUrl('javascript:alert(1)')).toBeUndefined();
    expect(webUrl('data:text/html,x')).toBeUndefined();
    expect(webUrl('/relative')).toBeUndefined();
    expect(webUrl(undefined)).toBeUndefined();
  });

  it('matches a thing by its id as text', () => {
    expect(sameItem(7, '7')).toBe(true);
    expect(sameItem(7, 8)).toBe(false);
    expect(sameItem(undefined, undefined)).toBe(false);
  });
});
