// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GuestApp from '@/next/features/designly/guest/guest-app';
import type { IGuestConfig } from '@/next/features/designly/guest/guest-config';

class FakeObserver {
  observe() {}
  disconnect() {}
}

const config: IGuestConfig = {
  v: 1,
  token: 'guest-token',
  title: 'Example design',
  rights: 'comment',
  expiresAt: null,
  view: null,
  boards: [{ id: 'main', title: 'Main', path: 'lib/my page.html?Name=a b', w: 800, h: 600 }],
  filesBase: '/s/guest-token/f/',
  commentsUrl: '',
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeObserver);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  HTMLElement.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('the guest design screen', () => {
  it('opens the current board cleanly in a new tab and keeps commenting available', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<GuestApp config={config} />);

    expect(screen.getByRole('button', { name: 'Comment' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in the browser' }));

    expect(open).toHaveBeenCalledWith('/s/guest-token/f/lib/my%20page.html?Name=a b', '_blank', 'noopener');
  });

  it('does not offer opening outside where the shared design has no board URL', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<GuestApp config={{ ...config, boards: [] }} />);

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByRole('menuitem', { name: 'Open in the browser' })).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });
});
