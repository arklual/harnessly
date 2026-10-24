// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenTarget } from '@/next/protocol/v2';

const loadOpenRefs = vi.hoisted(() => vi.fn());
vi.mock('@/next/commands/pages', () => ({ loadOpenRefs }));

import RefChip, { PICK_EXIT_MS, RefContext } from '@/next/features/chat/ref-chip';
import { GATHER_MS, resetOpenedRefs } from '@/next/stores/open-refs';

const gitlab = (project: string): OpenTarget => ({
  tab: 'gitlab',
  target: `https://gitlab.example.com/${project}/-/merge_requests/80`,
});
const one = gitlab('team/harnessly');
const several: OpenTarget = {
  ...gitlab('team/harnessly'),
  choices: [
    { ...gitlab('team/harnessly'), label: 'team/harnessly', detail: 'Chips that open' },
    { ...gitlab('other/harnessly'), label: 'other/harnessly', detail: null },
  ],
};

const scope = { machine: 'local', conv: 'tab-1' } as const;
const opened = vi.fn();
const fallback = vi.fn();

const draw = (open: OpenTarget | null, hint: string | null = 'harnessly') => {
  loadOpenRefs.mockImplementation((_m: string, _c: string, refs: string[]) =>
    Promise.resolve({ ok: true, value: { refs: refs.map((ref) => ({ ref, open })) } }),
  );
  render(
    <RefContext.Provider value={{ refs: {}, onOpen: fallback, scope, onOpenTarget: opened }}>
      <p>
        see <RefChip kind="mr" label="!80" hint={hint} /> there
      </p>
    </RefContext.Provider>,
  );
};

const settle = async () => {
  await act(async () => void (await vi.advanceTimersByTimeAsync(GATHER_MS + 10)));
};

beforeEach(() => {
  vi.useFakeTimers();
  opened.mockReset();
  fallback.mockReset();
  loadOpenRefs.mockReset();
});
afterEach(() => {
  cleanup();
  resetOpenedRefs();
  vi.useRealTimers();
});

describe('a merge request chip', () => {
  it('is plain text until the runtime says where it opens, and stays plain where it opens nowhere', async () => {
    draw(null);
    expect(document.querySelector('.hx-ref')).toBeNull();
    expect(screen.getByText(/see !80 there/)).toBeTruthy();
    await settle();
    expect(loadOpenRefs).toHaveBeenCalledWith('local', 'tab-1', ['harnessly !80']);
    expect(document.querySelector('.hx-ref')).toBeNull();
    expect(screen.getByText(/see !80 there/)).toBeTruthy();
  });

  it('opens the place the runtime named, with a click', async () => {
    draw(one);
    await settle();
    fireEvent.click(document.querySelector('.hx-ref')!);
    expect(opened).toHaveBeenCalledWith(one);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('asks which project when the number fits several, and opens the one picked', async () => {
    draw(several, null);
    await settle();
    expect(loadOpenRefs).toHaveBeenCalledWith('local', 'tab-1', ['!80']);
    const chip = document.querySelector('.hx-ref')!;
    fireEvent.click(chip);
    expect(opened).not.toHaveBeenCalled();
    const menu = screen.getByRole('menu');
    expect(menu.getAttribute('data-state')).toBe('open');
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'team/harnesslyChips that open',
      'other/harnessly',
    ]);
    fireEvent.click(screen.getByText('other/harnessly'));
    expect(opened).toHaveBeenCalledWith({ tab: 'gitlab', target: several.choices![1]!.target });
    expect(screen.getByRole('menu').getAttribute('data-state')).toBe('closing');
    await act(async () => void (await vi.advanceTimersByTimeAsync(PICK_EXIT_MS + 20)));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the list on Escape and on a press elsewhere without opening anything', async () => {
    draw(several);
    await settle();
    fireEvent.click(document.querySelector('.hx-ref')!);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.getByRole('menu').getAttribute('data-state')).toBe('closing');
    await act(async () => void (await vi.advanceTimersByTimeAsync(PICK_EXIT_MS + 20)));
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(document.querySelector('.hx-ref')!);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.getByRole('menu').getAttribute('data-state')).toBe('closing');
    expect(opened).not.toHaveBeenCalled();
  });
});
