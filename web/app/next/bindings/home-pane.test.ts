// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { contextOf, withChange, withoutTab, withReview } from '@/next/bindings/home-pane';
import { changeLinkOf } from '@/next/features/review/gitlab-pick';
import { EMPTY_HOME_PANE, type THomeTab } from '@/next/stores/home-pane-state';
import type { IPicked } from '@/next/features/review/review-picker';

const link = changeLinkOf('https://gitlab.example.com/team/app/-/merge_requests/5');
if (!link) throw new Error('link');
const PICKED: IPicked = { link, title: 'app !5', name: 'Queue', source: 'feat', target: 'main' };

describe('the start page pane', () => {
  it('opens one review picker and brings it forward again', () => {
    const one = withReview(EMPTY_HOME_PANE, 'r1');
    expect(one).toMatchObject({ open: true, active: 'r1', tabs: [{ id: 'r1', kind: 'review' }] });
    const back = withReview({ ...one, active: '' }, 'r2');
    expect(back.tabs).toHaveLength(1);
    expect(back.active).toBe('r1');
  });

  it('opens a change once, in front', () => {
    const one = withChange(withReview(EMPTY_HOME_PANE, 'r'), PICKED, 'c1');
    expect(one.active).toBe('c1');
    expect(one.tabs[1]).toMatchObject({ kind: 'change', url: link.url, title: 'app !5', source: 'feat' });
    const again = withChange({ ...one, active: 'r' }, PICKED, 'c2');
    expect(again.tabs).toHaveLength(2);
    expect(again.active).toBe('c1');
  });

  it('closing the tab in front brings its neighbour, then the tools', () => {
    const pane = withChange(withReview(EMPTY_HOME_PANE, 'r'), PICKED, 'c');
    const left = withoutTab(pane, 'c');
    expect(left.active).toBe('r');
    expect(withoutTab(left, 'r').active).toBe('');
    expect(withoutTab(pane, 'nope')).toBe(pane);
    expect(withoutTab(pane, 'r').active).toBe('c');
  });

  it('tells the agent what the tab knows', () => {
    const tab = withChange(EMPTY_HOME_PANE, PICKED, 'c').tabs[0] as Extract<THomeTab, { kind: 'change' }>;
    expect(contextOf(tab)).toEqual({ link, title: 'Queue', source: 'feat', target: 'main' });
    expect(contextOf({ ...tab, url: 'https://example.com/x' })).toBeNull();
  });
});
