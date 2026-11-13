// @vitest-environment jsdom
// The stack of what waits in the right column (HRN-1264): folded it is one card with the edges of the rest; a tap
// spreads it by chat with «Свернуть» and «Очистить всё»; a card opens in place, its line whole, and never leaves it.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pinLocale } from '@/next/i18n';
import NoticeStack from '@/next/features/smart-notice/stack';
import { SMART_KIND, type ISmartItem, type TSmartKind } from '@/next/features/smart-notice/smart-notice';
import { dismissDrops, setDrops, useDrops, type IDrop } from '@/next/stores/smart-drops';
import { renderHook } from '@testing-library/react';

beforeAll(() => pinLocale('en'));
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = 50_000_000;

const drop = (
  key: string,
  chatId: string | null,
  title: string,
  kind: TSmartKind = SMART_KIND.question,
): IDrop => {
  const item: ISmartItem = {
    key,
    kind,
    chatId,
    icon: 'message-circle-question',
    title,
    text: `What ${key} asks, a long line that is cut while the card is shut and whole once it is open`,
    at: NOW - 60_000,
    until: null,
  };
  return { item, what: `The whole question of ${key}` };
};

const stack = (drops: readonly IDrop[], onDismiss = vi.fn(), onBack = vi.fn()) =>
  render(
    <NoticeStack
      drops={drops}
      now={NOW}
      label="Waiting"
      onBack={onBack}
      onDismiss={onDismiss}
      onOpenChat={vi.fn()}
    />,
  );

describe('NoticeStack', () => {
  const three = [drop('a', 'c1', 'Landing'), drop('b', 'c1', 'Landing'), drop('c', 'c2', 'Billing')];

  it('folds several into one card with the count, and spreads them by chat on a tap', () => {
    const { container } = stack(three);
    expect(container.querySelector('.hx-ns')?.getAttribute('data-state')).toBe('folded');
    expect(container.querySelectorAll('.hx-ns__under')).toHaveLength(2);
    expect(screen.getByText('3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all: 3' }));
    expect(container.querySelector('.hx-ns')?.getAttribute('data-state')).toBe('spread');
    expect(container.querySelectorAll('.hx-ns__card')).toHaveLength(3);
    // Two of one chat stand together under its name; the chat of one has no heading.
    const names = [...container.querySelectorAll('.hx-ns__gname')].map((n) => n.textContent);
    expect(names).toEqual(['Landing2']);
    expect(screen.getByRole('button', { name: 'Show less' })).toBeTruthy();
  });

  it('folds back with its animation before the stack shows again', () => {
    vi.useFakeTimers();
    const { container } = stack(three);
    fireEvent.click(screen.getByRole('button', { name: 'Show all: 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(container.querySelector('.hx-ns__list')?.hasAttribute('data-folding')).toBe(true);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(container.querySelector('.hx-ns__list')).toBeNull();
    expect(container.querySelector('.hx-ns__pile')).toBeTruthy();
  });

  it('clears all at once', () => {
    const onDismiss = vi.fn();
    stack(three, onDismiss);
    fireEvent.click(screen.getByRole('button', { name: 'Show all: 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onDismiss).toHaveBeenCalledWith(['a', 'b', 'c']);
  });

  it('opens a card in place, the question whole, without asking the notice back', () => {
    const onBack = vi.fn();
    const { container } = stack([drop('a', 'c1', 'Landing')], vi.fn(), onBack);
    const card = container.querySelector('.hx-ns__card') as HTMLElement;
    fireEvent.click(card.querySelector('.hx-ns__hit') as HTMLElement);
    expect(card.hasAttribute('data-open')).toBe(true);
    expect(screen.getByText('The whole question of a')).toBeTruthy();
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('takes a card off with its flight, then tells', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { container } = stack([drop('a', 'c1', 'Landing')], onDismiss);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(container.querySelector('.hx-ns__card')?.hasAttribute('data-leaving')).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onDismiss).toHaveBeenCalledWith(['a']);
  });

  it('keeps a card answered elsewhere for its flight off', () => {
    vi.useFakeTimers();
    const { container, rerender } = stack([drop('a', 'c1', 'Landing')]);
    rerender(<NoticeStack drops={[]} now={NOW} label="Waiting" onBack={vi.fn()} onDismiss={vi.fn()} />);
    expect(container.querySelector('.hx-ns__card')?.hasAttribute('data-leaving')).toBe(true);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(container.querySelector('.hx-ns')).toBeNull();
  });
});

describe('dismissDrops', () => {
  it('hides a drop from the column until it stops waiting, and lets it back when it waits again', () => {
    const a = drop('a', 'c1', 'Landing');
    const b = drop('b', 'c2', 'Billing');
    const { result } = renderHook(() => useDrops());
    act(() => setDrops([a, b]));
    act(() => dismissDrops(['a']));
    expect(result.current.map((d) => d.item.key)).toEqual(['b']);
    act(() => setDrops([b]));
    act(() => setDrops([a, b]));
    expect(result.current.map((d) => d.item.key)).toEqual(['a', 'b']);
    act(() => setDrops([]));
  });
});
