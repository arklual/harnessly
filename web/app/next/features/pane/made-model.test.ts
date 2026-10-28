// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { pinLocale } from '@/next/i18n';
import {
  aboutOf,
  cachedMade,
  hostOf,
  iconOf,
  kindWord,
  mergeImages,
  rememberMade,
  resetMade,
} from '@/next/features/pane/made-model';
import type { MadeItem, Ms, Picture, Shot } from '@/next/protocol/v2';

beforeAll(() => pinLocale('en'));
afterEach(resetMade);

const shot = (id: string, name: string, at: number): Shot => ({ id, name, at: at as Ms });
const pic = (id: string, text: string): Picture => ({ id, text });
const item = (over: Partial<MadeItem>): MadeItem => ({
  kind: 'doc',
  ref: 'https://docs.example.com/a/spec',
  title: '',
  op: 'created',
  at: 1 as Ms,
  cover: null,
  designKind: null,
  ...over,
});

describe('mergeImages', () => {
  it('puts shots first, then the named pictures newest first', () => {
    const out = mergeImages(
      [shot('s1', 'a.png', 20), shot('s2', 'b.png', 10)],
      [pic('p1', '/tmp/old.png'), pic('p2', '/tmp/new.png')],
    );
    expect(out.map((x) => x.id)).toEqual(['s1', 's2', 'p2', 'p1']);
    expect(out[0].at).toBe(20);
    expect(out[2].at).toBeNull();
  });

  it('shows a picture whose file is already a shot once', () => {
    const out = mergeImages(
      [shot('s1', 'home.png', 5)],
      [pic('p1', '/work/out/home.png'), pic('p2', '/w/x.png')],
    );
    expect(out.map((x) => x.id)).toEqual(['s1', 'p2']);
  });

  it('keeps who looked at a shot', () => {
    const out = mergeImages([{ ...shot('s1', 'a.png', 1), agent: 'Phone' }], []);
    expect(out[0].agent).toBe('Phone');
  });
});

describe('a card', () => {
  it('knows its icon, host and kind word', () => {
    expect(iconOf(item({ kind: 'board' }))).toBe('layout-dashboard');
    expect(iconOf(item({ kind: 'design', ref: 'd1', designKind: 'slides' }))).toBe('presentation');
    expect(hostOf(item({}))).toBe('docs.example.com');
    expect(hostOf(item({ kind: 'design', ref: 'd1' }))).toBe('');
    expect(kindWord(item({ kind: 'board' }))).toBe('Board');
    expect(aboutOf(item({ kind: 'design', ref: 'd1', designKind: 'site' }))).toBe('Site');
  });

  it('does not show a board key as text', () => {
    expect(hostOf(item({ kind: 'board', ref: 'https://docs.example.com/b/flow?k=SECRET' }))).toBe(
      'docs.example.com',
    );
  });
});

describe('the kept list', () => {
  it('comes back after the memory is gone, and a broken one does not', () => {
    const made = { items: [item({ title: 'Spec' })], complete: true };
    rememberMade('c1', made);
    expect(cachedMade('c1')).toBe(made);
    localStorage.setItem('hx-next:made:v1', JSON.stringify({ c2: { items: 'x' } }));
    expect(cachedMade('c2')).toBeNull();
    expect(cachedMade('nobody')).toBeNull();
  });

  it('keeps the latest dozen chats', () => {
    for (let i = 0; i < 14; i += 1) rememberMade(`c${i}`, { items: [], complete: true });
    const kept = Object.keys(JSON.parse(localStorage.getItem('hx-next:made:v1') ?? '{}'));
    expect(kept).toHaveLength(12);
    expect(kept).not.toContain('c0');
  });
});
