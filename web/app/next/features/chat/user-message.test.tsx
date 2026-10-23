// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '@/next/features/chat/types';
import UserMessage from '@/next/features/chat/user-message';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const message = (state: Message['state']): Message => ({
  clientId: 'c1',
  text: 'Hello',
  attachments: [],
  mode: 'queue',
  createdAt: Date.now(),
  stateSince: Date.now(),
  state,
});

const look = () => document.querySelector('.hx-msg-user')?.getAttribute('data-send');

describe('UserMessage', () => {
  it('goes pale at once, says «longer than usual» at 3 s and offers Retry / Delete at 15 s', () => {
    render(
      <UserMessage
        text="Hello"
        attachments={[]}
        outgoing={message({ k: 'submitting' })}
        offline={false}
        onRetry={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(look()).toBe('sending');
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.getByText('Takes longer than usual…')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(12_000));
    expect(look()).toBe('failed');
    expect(screen.getByText('Not confirmed')).toBeTruthy();
    expect(screen.getByText('Retry')).toBeTruthy();
    expect(screen.getByText('Delete')).toBeTruthy();
  });

  it('waits for the network instead of failing while offline', () => {
    render(
      <UserMessage
        text="Hello"
        attachments={[]}
        outgoing={message({ k: 'submitting' })}
        offline
        onRetry={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByText('Goes out when the connection is back')).toBeTruthy();
  });

  it('turns the pressed action busy until the store answers', async () => {
    let resolve!: () => void;
    const onDelete = vi.fn(() => new Promise<void>((ok) => (resolve = ok)));
    render(
      <UserMessage
        text="Hello"
        attachments={[]}
        outgoing={message({ k: 'failed', code: 'refused', retryable: true, at: Date.now() })}
        offline={false}
        onRetry={vi.fn()}
        onDelete={onDelete}
      />,
    );
    expect(screen.getByText('Not sent: the machine refused it')).toBeTruthy();
    fireEvent.click(screen.getByText('Delete'));
    expect(onDelete).toHaveBeenCalledWith('c1');
    expect(screen.getByText('Delete').closest('button')?.getAttribute('data-busy')).toBe('true');
    expect(screen.getByText('Retry').closest('button')?.disabled).toBe(true);
    await act(async () => resolve());
    expect(screen.getByText('Delete').closest('button')?.getAttribute('data-busy')).toBeNull();
  });
});
