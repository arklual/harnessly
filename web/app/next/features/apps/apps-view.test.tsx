// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { pinLocale } from '@/next/i18n';
import AppsView, { type IAppsViewProps } from '@/next/features/apps/apps-view';
import type { AppFeed, AppRow, AppsFeed } from '@/next/protocol/v2';

beforeAll(() => pinLocale('en'));
afterEach(cleanup);

const NOW = 1_792_656_000_000;
const DAY = 86_400_000;

const row = (patch: Partial<AppRow>): AppRow => ({
  key: 'TCK-1',
  id: 'TCK-1',
  title: 'First',
  url: 'https://tracker.example.com/issue/TCK-1',
  state: 'In Progress',
  flag: null,
  tone: 'accent',
  project: null,
  person: 'Ann',
  target: null,
  updatedAt: NOW - DAY,
  progress: { done: 1, total: 2 },
  ...patch,
});

const tracker = (rows: AppRow[]): AppFeed => ({
  id: 'tracker',
  state: 'ready',
  reason: null,
  host: 'tracker.example.com',
  sections: [
    { id: 'epics', rows },
    { id: 'stale', rows: [] },
  ],
});

const gitlab = (patch: Partial<AppFeed> = {}): AppFeed => ({
  id: 'gitlab',
  state: 'ready',
  reason: null,
  host: 'gitlab.example.com',
  sections: [
    { id: 'review', rows: [] },
    { id: 'stale', rows: [] },
  ],
  ...patch,
});

const feedOf = (...apps: AppFeed[]): AppsFeed => ({ at: NOW, staleDays: 5, apps });

const props = (patch: Partial<IAppsViewProps> = {}): IAppsViewProps => ({
  feed: feedOf(tracker([row({}), row({ key: 'TCK-2', id: 'TCK-2', title: 'Second' })]), gitlab()),
  error: null,
  tab: 'tracker',
  onTab: vi.fn(),
  picked: new Set(),
  onToggle: vi.fn(),
  onClear: vi.fn(),
  onChat: vi.fn(),
  onRetry: vi.fn(),
  onOpenDrawer: vi.fn(),
  onSettings: vi.fn(),
  now: NOW,
  ...patch,
});

describe('AppsView', () => {
  it('draws the tabs, the sections and the rows with their words', () => {
    render(<AppsView {...props()} />);
    expect(screen.getByRole('heading', { name: 'Apps' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Tracker', 'GitLab']);
    expect(screen.getByRole('tab', { name: 'Tracker' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('My epics')).toBeTruthy();
    expect(screen.getByText('More than 5 days without a move')).toBeTruthy();
    const first = screen.getAllByRole('checkbox')[0]!;
    expect(within(first).getByText('TCK-1')).toBeTruthy();
    expect(within(first).getByText('1 of 2 tasks done')).toBeTruthy();
    expect(within(first).getByText('In progress')).toBeTruthy();
    // A section the service holds nothing for says so instead of drawing nothing.
    expect(screen.getByText('Nothing stands still')).toBeTruthy();
  });

  it('picks a row by a click or the keyboard, and the check follows the picked set', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<AppsView {...props({ onToggle })} />);
    const [first, second] = screen.getAllByRole('checkbox');
    fireEvent.click(first!);
    fireEvent.keyDown(second!, { key: ' ' });
    expect(onToggle.mock.calls).toEqual([['TCK-1'], ['TCK-2']]);
    expect(first!.getAttribute('aria-checked')).toBe('false');
    rerender(<AppsView {...props({ onToggle, picked: new Set(['TCK-1']) })} />);
    expect(screen.getAllByRole('checkbox')[0]!.getAttribute('aria-checked')).toBe('true');
  });

  it('takes one row into a new chat from its own button without picking it', () => {
    const onChat = vi.fn();
    const onToggle = vi.fn();
    render(<AppsView {...props({ onChat, onToggle })} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Discuss in a new chat' })[1]!);
    expect(onChat).toHaveBeenCalledTimes(1);
    expect((onChat.mock.calls[0]![0] as AppRow[]).map((r) => r.id)).toEqual(['TCK-2']);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('shows the bar for the picked rows, takes them into a chat, and lets the bar go with an exit', () => {
    vi.useFakeTimers();
    try {
      const onChat = vi.fn();
      const onClear = vi.fn();
      const open = props({ onChat, onClear, picked: new Set(['TCK-1', 'TCK-2']) });
      const { rerender } = render(<AppsView {...open} />);
      const bar = screen.getByRole('region', { name: 'Selected' });
      expect(within(bar).getByText('2 tasks')).toBeTruthy();
      fireEvent.click(within(bar).getByRole('button', { name: 'Clear selection' }));
      expect(onClear).toHaveBeenCalled();
      fireEvent.click(within(bar).getByRole('button', { name: 'Discuss in a new chat' }));
      expect((onChat.mock.calls[0]![0] as AppRow[]).map((r) => r.id)).toEqual(['TCK-1', 'TCK-2']);

      rerender(<AppsView {...props({ onChat, onClear })} />);
      const leaving = screen.getByRole('region', { name: 'Selected' });
      expect(leaving.getAttribute('data-state')).toBe('closing');
      expect(within(leaving).getByText('2 tasks')).toBeTruthy();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.queryByRole('region', { name: 'Selected' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('names a single picked row by its id', () => {
    render(<AppsView {...props({ picked: new Set(['TCK-2']) })} />);
    expect(within(screen.getByRole('region', { name: 'Selected' })).getByText('TCK-2')).toBeTruthy();
  });

  it('says why an app is not there, with the host, and offers another look unless nothing can change', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <AppsView
        {...props({
          tab: 'gitlab',
          onRetry,
          feed: feedOf(tracker([]), gitlab({ state: 'off', reason: 'no-token', sections: [] })),
        })}
      />,
    );
    expect(screen.getByText('Not connected')).toBeTruthy();
    expect(screen.getByText(/no token of yours for gitlab\.example\.com/)).toBeTruthy();
    expect(screen.getByText(/GITLAB_SELF_TOKEN/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
    expect(screen.queryByRole('checkbox')).toBeNull();

    rerender(
      <AppsView
        {...props({
          tab: 'gitlab',
          feed: feedOf(tracker([]), gitlab({ state: 'failed', reason: 'unreachable', sections: [] })),
        })}
      />,
    );
    expect(screen.getByText('Could not read')).toBeTruthy();
    expect(screen.getByText(/does not answer/)).toBeTruthy();

    rerender(
      <AppsView
        {...props({
          tab: 'gitlab',
          feed: feedOf(
            tracker([]),
            gitlab({ state: 'off', reason: 'not-configured', host: null, sections: [] }),
          ),
        })}
      />,
    );
    expect(screen.getByText(/no GitLab address/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says that the machine could not be asked at all, and asks again on request', () => {
    const onRetry = vi.fn();
    render(<AppsView {...props({ feed: null, error: 'The machine did not answer in time', onRetry })} />);
    expect(screen.getByText('Could not load the apps')).toBeTruthy();
    expect(screen.getByText('The machine did not answer in time')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('switches the tab and opens the drawer', () => {
    const onTab = vi.fn();
    const onOpenDrawer = vi.fn();
    render(<AppsView {...props({ onTab, onOpenDrawer })} />);
    fireEvent.click(screen.getByRole('tab', { name: 'GitLab' }));
    expect(onTab).toHaveBeenCalledWith('gitlab');
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(onOpenDrawer).toHaveBeenCalled();
  });
});
