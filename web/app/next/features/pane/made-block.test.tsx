// @vitest-environment jsdom
// «Сделано в этом чате»: nothing before the chat has said (a skeleton only when slow), nothing when nothing was made,
// pictures then cards, a press on a card says which, and the block leaves with an exit.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pinLocale } from '@/next/i18n';
import MadeBlock, { type IMadeCard, type IMadePicture } from '@/next/features/pane/made-block';

beforeAll(() => pinLocale('en'));
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const PICS: IMadePicture[] = [
  { id: 'a', name: 'home.png', src: '/shot/a', caption: 'Agent · now' },
  { id: 'b', name: 'form.png', src: '/shot/b' },
];
const CARDS: IMadeCard[] = [
  { id: 'doc:https://d/a/spec', icon: 'file-text', title: 'Spec', pending: false, about: 'd' },
  { id: 'design:landing', icon: 'palette', title: 'Landing', pending: false, about: 'Site' },
];

describe('MadeBlock', () => {
  it('draws nothing before the chat has said, a skeleton only when it is slow', () => {
    const { container } = render(<MadeBlock pictures={null} cards={null} onOpen={vi.fn()} />);
    expect(container.querySelector('.hx-made')).toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(container.querySelectorAll('.hx-sk')).toHaveLength(6);
    expect(screen.getByText('Made in this chat')).toBeTruthy();
  });

  it('is not there when nothing was made', () => {
    const { container } = render(<MadeBlock pictures={[]} cards={[]} onOpen={vi.fn()} />);
    act(() => void vi.advanceTimersByTime(400));
    expect(container.querySelector('.hx-made')).toBeNull();
  });

  it('shows the pictures, then the cards in order, and says which card was pressed', () => {
    const onOpen = vi.fn();
    const { container } = render(<MadeBlock pictures={PICS} cards={CARDS} onOpen={onOpen} />);
    expect(container.querySelectorAll('.hx-made__pic')).toHaveLength(2);
    const names = [...container.querySelectorAll('.hx-made__name')].map((x) => x.textContent);
    expect(names).toEqual(['Spec', 'Landing']);
    fireEvent.click(screen.getByRole('button', { name: /Landing/ }));
    expect(onOpen).toHaveBeenCalledWith(CARDS[1]);
  });

  it('draws a block of pictures alone, and of cards alone', () => {
    const { container, rerender } = render(<MadeBlock pictures={PICS} cards={[]} onOpen={vi.fn()} />);
    expect(container.querySelector('.hx-made__list')).toBeNull();
    rerender(<MadeBlock pictures={[]} cards={CARDS} onOpen={vi.fn()} />);
    expect(container.querySelector('.hx-made__pics')).toBeNull();
    expect(container.querySelectorAll('.hx-made__card')).toHaveLength(2);
  });

  it('leaves with an exit when what it shows goes', () => {
    const { container, rerender } = render(<MadeBlock pictures={[]} cards={CARDS} onOpen={vi.fn()} />);
    expect(container.querySelector('.hx-made')?.getAttribute('data-state')).toBe('open');
    rerender(<MadeBlock pictures={[]} cards={[]} onOpen={vi.fn()} />);
    expect(container.querySelector('.hx-made')?.getAttribute('data-state')).toBe('closing');
    act(() => void vi.advanceTimersByTime(400));
    expect(container.querySelector('.hx-made')).toBeNull();
  });

  it('stands a bar in for a name that is still being read, and the name once it is', () => {
    const wait: IMadeCard[] = [{ ...CARDS[0], title: 'Document', pending: true }];
    const { container, rerender } = render(<MadeBlock pictures={[]} cards={wait} onOpen={vi.fn()} />);
    expect(container.querySelectorAll('.hx-made__name-sk')).toHaveLength(1);
    expect(screen.queryByText('Document')).toBeNull();
    rerender(
      <MadeBlock pictures={[]} cards={[{ ...wait[0], title: 'Spec', pending: false }]} onOpen={vi.fn()} />,
    );
    expect(container.querySelectorAll('.hx-made__name-sk')).toHaveLength(0);
    expect(screen.getByText('Spec')).toBeTruthy();
  });

  it('opens a picture full size', () => {
    render(<MadeBlock pictures={PICS} cards={[]} onOpen={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'home.png' }));
    expect(screen.getByText('Agent · now')).toBeTruthy();
  });
});
