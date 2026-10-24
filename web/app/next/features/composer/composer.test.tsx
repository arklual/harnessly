// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Composer, { type IComposerProps } from '@/next/features/composer/composer';
import Queue from '@/next/features/composer/queue';
import type { QueueRow } from '@/next/features/composer/types';

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const props = (over: Partial<IComposerProps> = {}): IComposerProps => ({
  value: 'also check the logs',
  onChange: vi.fn(),
  onSubmit: vi.fn(),
  mode: 'working',
  onStop: () => Promise.resolve(),
  picker: null,
  attachments: [],
  onFiles: vi.fn(),
  onRemoveAttachment: vi.fn(),
  onRetryAttachment: vi.fn(),
  recording: null,
  onCancelRecording: vi.fn(),
  onFinishRecording: vi.fn(),
  maxText: 1000,
  ...over,
});

describe('Composer while the agent works', () => {
  it('shows one button: the arrow queues a written message, no stop or «Now» beside it', () => {
    const onSubmit = vi.fn();
    render(<Composer {...props({ onSubmit })} />);
    expect(screen.queryByRole('button', { name: 'Now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stop the agent' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Queue it · ⌃↵ straight into the turn' }));
    expect(onSubmit).toHaveBeenLastCalledWith('queue');
  });

  it('shows the stop instead of the arrow while the field is empty', () => {
    const { rerender } = render(<Composer {...props({ value: '' })} />);
    expect(screen.getByRole('button', { name: 'Stop the agent' })).toBeTruthy();
    rerender(<Composer {...props({ mode: 'idle' })} />);
    expect(screen.queryByRole('button', { name: 'Stop the agent' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('Ctrl+Enter sends into the turn, Enter into the queue', () => {
    const onSubmit = vi.fn();
    render(<Composer {...props({ onSubmit })} />);
    const field = screen.getByRole('textbox');
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    expect(onSubmit).toHaveBeenLastCalledWith('now');
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSubmit).toHaveBeenLastCalledWith('queue');
  });
});

describe('Queue rows', () => {
  const row: QueueRow = {
    clientId: 'c1',
    text: 'later',
    attachments: [],
    state: { k: 'queued', position: 1, reason: 'agent-busy' },
  };
  const queue = (working: boolean, onSendNow = vi.fn(() => Promise.resolve())) =>
    render(
      <Queue
        rows={[row]}
        paused={null}
        waitingLimit={false}
        working={working}
        onSendNow={onSendNow}
        onRemove={vi.fn()}
        onResume={vi.fn()}
        onRetry={vi.fn()}
      />,
    );

  it('says a waiting row goes when the agent finishes, and offers «Now» into the turn', () => {
    const onSendNow = vi.fn(() => Promise.resolve());
    queue(true, onSendNow);
    expect(screen.getByText('goes when the agent finishes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Now/ }));
    expect(onSendNow).toHaveBeenCalledWith('c1');
  });

  it('has no such note and no «Now» when the agent does not work', () => {
    queue(false);
    expect(screen.queryByText('goes when the agent finishes')).toBeNull();
    expect(screen.queryByRole('button', { name: /Now/ })).toBeNull();
  });
});

describe('Composer limits chip', () => {
  const left = {
    state: 'ready',
    provider: 'claude',
    limits: {
      fiveHour: { usedPct: 40, resetsAt: Date.now() / 1000 + 7200, forecast: null },
      sevenDay: null,
      updatedAt: null,
      plan: null,
      error: null,
    },
  } as const;

  it('puts what is left of the agent beside the model pill, and nothing before the machine answers', () => {
    const { rerender } = render(<Composer {...props({ mode: 'idle' })} />);
    expect(screen.queryByRole('button', { name: /limits/ })).toBeNull();
    rerender(<Composer {...props({ mode: 'idle', limits: left })} />);
    expect(screen.getByRole('button', { name: /Claude limits/ }).textContent).toContain('60%');
  });
});

describe('Composer files', () => {
  it('offers a retry on a file that did not upload', () => {
    const onRetryAttachment = vi.fn();
    const file = {
      id: 'up-1',
      name: 'shot.png',
      kind: 'image',
      status: 'error',
      error: 'Машина не ответила вовремя',
    } as const;
    render(<Composer {...props({ attachments: [file], onRetryAttachment })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry shot.png' }));
    expect(onRetryAttachment).toHaveBeenCalledWith('up-1');
  });
});
