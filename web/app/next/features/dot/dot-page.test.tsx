// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DotPage from '@/next/features/dot/dot-page';
import * as dotApi from '@/next/features/dot/api';

afterEach(cleanup);

vi.mock('@/next/features/dot/api', () => ({
  fetchDotState: vi.fn(),
  sendDotMessage: vi.fn(),
  runDotAction: vi.fn(),
  setDotPaused: vi.fn(),
  createDotWatchItem: vi.fn(),
  deleteDotWatchItem: vi.fn(),
}));

describe('DotPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The composer is the product's own (HRN-1916): it measures the field and asks the media queries.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  });

  it('renders Dot messages, sends a reply, completes an action, and pauses via right pane', async () => {
    vi.mocked(dotApi.fetchDotState).mockResolvedValue({
      paused: false,
      activeSlots: 0,
      maxSlots: 2,
      messages: [
        {
          id: 'dm_1',
          userId: 'u1',
          role: 'dot',
          body: 'Починил гонку в TestStoreSync, тесты зелёные.',
          stepNote: 'Проверил origin/main и прогнал тесты (3 мин)',
          sourceKind: 'own',
          createdAt: Date.UTC(2026, 11, 3, 17, 54),
          actions: [
            { id: 'merge', label: 'Влить !1184', primary: true, kind: 'merge', doneText: 'MR !1184 влит' },
          ],
        },
      ],
      watchItems: [
        {
          id: 'dw_1',
          kind: 'reminder',
          title: 'Теннис с Андреем',
          sourceKind: 'own',
          status: 'active',
          updatedAt: Date.UTC(2026, 11, 3, 17, 0),
        },
      ],
    });
    vi.mocked(dotApi.sendDotMessage).mockResolvedValue({
      runId: 'dr_1',
      message: {
        id: 'dm_2',
        userId: 'u1',
        role: 'user',
        body: 'Спасибо, вливай',
        sourceKind: 'own',
        createdAt: Date.UTC(2026, 11, 3, 17, 55),
      },
    });
    vi.mocked(dotApi.runDotAction).mockResolvedValue({
      message: {
        id: 'dm_1',
        userId: 'u1',
        role: 'dot',
        body: 'Починил гонку в TestStoreSync, тесты зелёные.',
        sourceKind: 'own',
        createdAt: Date.UTC(2026, 11, 3, 17, 54),
        actions: [
          { id: 'merge', label: 'Влить !1184', primary: true, done: true, doneText: 'MR !1184 влит' },
        ],
      },
    });
    vi.mocked(dotApi.setDotPaused).mockResolvedValue({ paused: true });

    render(<DotPage />);

    expect(await screen.findByText('Починил гонку в TestStoreSync, тесты зелёные.')).toBeTruthy();

    // Send user reply
    const input = screen.getByPlaceholderText('Написать Доту…');
    fireEvent.change(input, { target: { value: 'Спасибо, вливай' } });
    fireEvent.click(screen.getByLabelText('Отправить'));
    expect(await screen.findByText('Спасибо, вливай')).toBeTruthy();

    // Click inline action
    fireEvent.click(screen.getByRole('button', { name: 'Влить !1184' }));
    expect(await screen.findByText('MR !1184 влит')).toBeTruthy();

    // Open Watch right pane and toggle pause
    fireEvent.click(screen.getByLabelText('На контроле'));
    expect(await screen.findByText('Теннис с Андреем')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Поставить Дот на паузу' }));
    await waitFor(() => expect(dotApi.setDotPaused).toHaveBeenCalledWith(true));
  });
});
