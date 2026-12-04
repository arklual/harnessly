// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DeckCommentLayer } from '@/next/features/designly/deck/deck-comments';
import {
  closeDeckDraft,
  startDeckPick,
  stopDeckPick,
  useDeckPick,
} from '@/next/features/designly/deck/comment-ui';
import { readDeckMessage } from '@/next/features/designly/deck/bridge';
import type { IDeckComments } from '@/next/features/designly/deck/use-deck-comments';

const stubComments = (): IDeckComments => ({
  items: [],
  open: 0,
  add: vi.fn(async () => true),
  resolve: vi.fn(async () => true),
});

const Harness = ({ artifact, boardPick = false }: { artifact: string; boardPick?: boolean }) => {
  const pick = useDeckPick(artifact);
  return (
    <div className="hx-deck">
      <div className="hx-deck__slot">
        <DeckCommentLayer
          artifact={artifact}
          slideIndex={0}
          comments={stubComments()}
          boardPick={boardPick}
          phone={false}
          onAdded={() => {}}
        />
      </div>
      <span data-testid="draft">{pick.draft ? `${pick.draft.x},${pick.draft.y}` : 'none'}</span>
    </div>
  );
};

describe('presentation comment picking', () => {
  afterEach(() => {
    cleanup();
    stopDeckPick('deck-1');
    closeDeckDraft('deck-1');
  });

  it('clicking the pick bar never places a comment draft on the bar', () => {
    startDeckPick('deck-1');
    render(<Harness artifact="deck-1" boardPick={false} />);
    const bar = screen.getByRole('status');
    fireEvent.click(bar);
    expect(screen.getByTestId('draft').textContent).toBe('none');
  });

  it('lets clicks pass through to slide component picker when boardPick is true', () => {
    startDeckPick('deck-1');
    const { container } = render(<Harness artifact="deck-1" boardPick={true} />);
    const clayer = container.querySelector('.hx-deck-clayer');
    expect(clayer?.getAttribute('data-pick')).toBeNull();
  });

  it('parses tk:picked component label and tk:pick off from slide bridge', () => {
    expect(
      readDeckMessage({
        type: 'tk:picked',
        point: [320, 180],
        component: 'HeroCard',
        text: 'Welcome',
      }),
    ).toEqual({ k: 'held', x: 320, y: 180, label: 'HeroCard' });

    expect(
      readDeckMessage({
        type: 'tk:picked',
        rect: { x: 100, y: 200, width: 80, height: 40 },
        text: 'Pricing',
      }),
    ).toEqual({ k: 'held', x: 140, y: 220, label: 'Pricing' });

    expect(readDeckMessage({ type: 'tk:pick', on: false })).toEqual({ k: 'pick-off' });
  });
});
