import { describe, expect, it } from 'vitest';
import { HOME, ROUTE, parseRoute, routePath } from '@/next/routes/routes';

describe('routes', () => {
  it('reads a chat address and writes it back the same', () => {
    expect(parseRoute('/c/tab-12')).toEqual({ kind: ROUTE.chat, id: 'tab-12' });
    expect(parseRoute('/c/agent:runner-2:tab-1?x=1')).toEqual({
      kind: ROUTE.chat,
      id: 'agent:runner-2:tab-1',
    });
    expect(routePath({ kind: ROUTE.chat, id: 'agent:runner-2:tab-1' })).toBe('/c/agent:runner-2:tab-1');
    expect(routePath({ kind: ROUTE.chat, id: 'a b/c' })).toBe('/c/a%20b%2Fc');
    expect(parseRoute(routePath({ kind: ROUTE.chat, id: 'a b/c' }))).toEqual({
      kind: ROUTE.chat,
      id: 'a b/c',
    });
  });

  it('reads the screens of «More» and writes them back the same', () => {
    expect(parseRoute('/stats')).toEqual({ kind: ROUTE.stats });
    expect(parseRoute('/efficiency/')).toEqual({ kind: ROUTE.efficiency });
    expect(routePath({ kind: ROUTE.stats })).toBe('/stats');
    expect(routePath({ kind: ROUTE.efficiency })).toBe('/efficiency');
  });

  it('reads the Apps screen with or without the closing slash and writes it back the same', () => {
    expect(parseRoute('/apps')).toEqual({ kind: ROUTE.apps });
    expect(parseRoute('/apps/?tab=gitlab')).toEqual({ kind: ROUTE.apps });
    expect(routePath({ kind: ROUTE.apps })).toBe('/apps');
    expect(parseRoute('/apps/extra')).toEqual(HOME);
  });

  it('anything else is the greeting', () => {
    expect(parseRoute('/')).toEqual(HOME);
    expect(parseRoute('/c/')).toEqual(HOME);
    expect(parseRoute('/settings')).toEqual(HOME);
    expect(parseRoute('/c/%E0%A4%A')).toEqual(HOME);
    expect(routePath(HOME)).toBe('/');
  });
});
