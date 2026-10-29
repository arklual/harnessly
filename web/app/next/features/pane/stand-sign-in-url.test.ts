import { describe, expect, it, vi } from 'vitest';

vi.mock('@/platform/config', () => ({ appConfig: () => ({ standDomain: '.preview.ticksly.ru' }) }));

const load = () => import('@/next/features/pane/stand-sign-in');

describe('standSignInUrl', () => {
  it("starts the stand's own oauth2 sign-in and brings the person back to the page", async () => {
    const { standSignInUrl } = await load();
    const url = new URL(
      standSignInUrl('https://agent-tck-3271-787126.preview.ticksly.ru', '/adminpanel/x?a=1') ?? '',
    );
    expect(url.origin).toBe('https://agent-tck-3271-787126.preview.ticksly.ru');
    expect(url.pathname).toBe('/oauth2/start');
    expect(url.searchParams.get('rd')).toBe(
      'https://agent-tck-3271-787126.preview.ticksly.ru/adminpanel/x?a=1',
    );
  });

  it("returns to the stand's root from the sign-in pages themselves", async () => {
    const { standSignInUrl } = await load();
    const url = new URL(standSignInUrl('https://s1.preview.ticksly.ru', '/oauth2/callback?code=1') ?? '');
    expect(url.searchParams.get('rd')).toBe('https://s1.preview.ticksly.ru');
  });

  it('is null for pages that are not stands', async () => {
    const { standSignInUrl } = await load();
    expect(standSignInUrl('https://example.org', '/')).toBeNull();
    expect(standSignInUrl('https://ai-sergey-7.preview.ticksly.ru', '/')).toBeNull();
    expect(standSignInUrl('https://auth.preview.ticksly.ru', '/')).toBeNull();
    expect(standSignInUrl('http://s1.preview.ticksly.ru', '/')).toBeNull();
  });
});
