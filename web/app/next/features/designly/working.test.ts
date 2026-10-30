import { describe, expect, it } from 'vitest';
import type { IDesign } from '@/next/features/designly/api';
import { workingDesigns } from '@/next/features/designly/working';

const design = (id: string, updatedAt: number, extra: Partial<IDesign> = {}): IDesign => ({
  id,
  title: id,
  updatedAt,
  kind: 'site',
  pinned: false,
  cover: null,
  projectPath: `/srv/design/${id}`,
  boards: [],
  convs: [],
  ...extra,
});

describe('workingDesigns', () => {
  it('keeps only the designs a chat worked on', () => {
    const rows = workingDesigns([
      design('idle', 30),
      design('own', 10, { convs: ['tab-1'] }),
      design('touched', 20, { touchedBy: ['tab-2'] }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['touched', 'own']);
  });

  it('puts the pinned first, then the latest changed', () => {
    const rows = workingDesigns([
      design('old', 10, { convs: ['a'] }),
      design('new', 30, { convs: ['b'] }),
      design('pinned', 5, { convs: ['c'], pinned: true }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(['pinned', 'new', 'old']);
  });
});
