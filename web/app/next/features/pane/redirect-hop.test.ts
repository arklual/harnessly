import { describe, expect, it } from 'vitest';
import { followsRedirect, makeHops } from '@/next/features/pane/redirect-hop';

const sites = ['admin.example.ru', '*.preview.example.ru'];

describe('a redirect of the pane browser', () => {
  it('is followed to our sites and their sign-in hosts, not elsewhere', () => {
    expect(followsRedirect('https://admin.example.ru/login', sites, [])).toBe(true);
    expect(followsRedirect('https://s1.preview.example.ru/', sites, [])).toBe(true);
    expect(followsRedirect('https://id.example.ru/realms/x/auth?client_id=a', sites, ['id.example.ru'])).toBe(
      true,
    );
    expect(followsRedirect('http://id.example.ru/', sites, ['id.example.ru'])).toBe(false);
    expect(followsRedirect('https://evil.example.com/', sites, ['id.example.ru'])).toBe(false);
    expect(followsRedirect('https://u:p@admin.example.ru/', sites, [])).toBe(false);
    expect(followsRedirect('javascript:alert(1)', sites, [])).toBe(false);
  });

  it('stops a loop after the limit, and starts again once the window passed', () => {
    const take = makeHops(3, 1000);
    expect([take(0), take(10), take(20), take(30)]).toEqual([true, true, true, false]);
    expect(take(1015)).toBe(true);
  });
});
