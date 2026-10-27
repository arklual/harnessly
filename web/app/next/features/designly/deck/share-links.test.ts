import { describe, expect, it } from 'vitest';
import type { IGuestLink } from '@/next/features/designly/access/api';
import { deckLinkOf, liveLinks, otherLinks, revokeAll } from '@/next/features/designly/deck/share-links';

const link = (id: string, extra: Partial<IGuestLink> = {}): IGuestLink => ({
  id,
  title: id,
  rights: 'view',
  expiresAt: null,
  revokedAt: null,
  opens: 0,
  createdAt: '2026-01-01T00:00:00Z',
  url: `https://example.org/s/${id}`,
  comments: 0,
  ...extra,
});

describe('share links', () => {
  const now = Date.parse('2026-06-01T00:00:00Z');
  const links = [
    link('deck', { view: { deck: 'slides', pdf: true, stats: true } }),
    link('site'),
    link('gone', { revokedAt: '2026-02-01T00:00:00Z' }),
    link('old', { expiresAt: '2026-03-01T00:00:00Z' }),
  ];

  it('counts every live link, not only the deck one', () => {
    const live = liveLinks(links, now);
    expect(live.map((l) => l.id)).toEqual(['deck', 'site']);
    expect(deckLinkOf(live)?.id).toBe('deck');
    expect(otherLinks(live).map((l) => l.id)).toEqual(['site']);
  });

  it('revokes all live links and keeps going when one fails', async () => {
    const called: string[] = [];
    const out = await revokeAll(liveLinks(links, now), async (id) => {
      called.push(id);
      if (id === 'site') throw new Error('refused');
    });
    expect(called).toEqual(['deck', 'site']);
    expect(out).toEqual({ revoked: ['deck'], failed: ['site'] });
  });
});
