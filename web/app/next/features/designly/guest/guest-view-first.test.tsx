// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readGuestConfig, type IGuestConfig } from '@/next/features/designly/guest/guest-config';
import { initialWho } from '@/next/features/designly/guest/guest-comments';
import GuestBarActions from '@/next/features/designly/guest/guest-bar-actions';
import GuestVideo from '@/next/features/designly/guest/guest-video';

const baseConfig = (over: Partial<IGuestConfig> = {}): IGuestConfig => ({
  v: 1,
  token: 'tok-1',
  title: 'Demo',
  rights: 'comment',
  expiresAt: null,
  view: null,
  boards: [{ id: 's1', title: 'Scene 1', path: 'slide-1.dc.html', w: 1920, h: 1080 }],
  kind: 'site',
  deck: null,
  filesBase: '/s/tok-1/f/',
  commentsUrl: '/s/tok-1/comments',
  mediaBase: '/s/tok-1/m/',
  seenUrl: '/s/tok-1/seen',
  me: null,
  signInUrl: 'https://hub.example.test/signin?next=%2Fs%2Ftok-1%2F',
  workspaceUrl: 'https://hub.example.test/agents/designly/demo',
  ...over,
});

describe('view-first share viewer', () => {
  afterEach(cleanup);
  it('parses me, signInUrl, workspaceUrl and rejects unsafe protocols', () => {
    const doc = document.implementation.createHTMLDocument();
    const script = doc.createElement('script');
    script.id = 'guest-config';
    script.type = 'application/json';
    script.textContent = JSON.stringify({
      v: 1,
      token: 'abc',
      title: 'T',
      rights: 'comment',
      boards: [{ id: 'b1', title: 'Home', path: 'index.html', w: 1280, h: 720 }],
      filesBase: '/s/abc/f/',
      commentsUrl: '/s/abc/comments',
      me: { name: 'Roman', email: 'r@example.test' },
      signInUrl: 'javascript:alert(1)',
      workspaceUrl: 'https://hub.example.test/agents/designly/demo',
    });
    doc.head.appendChild(script);
    const parsed = readGuestConfig(doc);
    expect(parsed?.me).toEqual({ name: 'Roman', email: 'r@example.test' });
    expect(parsed?.signInUrl).toBeNull();
    expect(parsed?.workspaceUrl).toBe('https://hub.example.test/agents/designly/demo');
  });

  it('shows Sign in + Open in Workspace when anonymous, and only Open in Workspace when signed in', () => {
    const { rerender } = render(<GuestBarActions config={baseConfig()} />);
    expect(screen.getByRole('link', { name: /войти|sign in/i }).getAttribute('href')).toContain('/signin');
    expect(screen.getByRole('link', { name: /workspace/i }).getAttribute('href')).toContain(
      '/agents/designly/demo',
    );

    rerender(<GuestBarActions config={baseConfig({ me: { name: 'Roman', email: 'r@example.test' } })} />);
    expect(screen.queryByRole('link', { name: /войти|sign in/i })).toBeNull();
    expect(screen.getByRole('link', { name: /workspace/i })).not.toBeNull();
  });

  it('uses signed-in hub identity for initialWho without prompting for a guest name', () => {
    localStorage.clear();
    expect(initialWho(null).name).toBe('');
    expect(initialWho({ name: 'Roman', email: 'r@example.test' }).name).toBe('Roman');
    expect(initialWho({ name: '', email: 'r@example.test' }).name).toBe('r@example.test');
  });

  it('allows video playback on general share links where config.view is null', () => {
    const cfg = baseConfig({
      kind: 'slides',
      view: null,
      deck: {
        type: 'video',
        pdf: false,
        video: { chapters: [{ page: 's1', title: 'Intro', t: 0 }], formats: ['16:9'], durMs: 5000 },
      },
    });
    const { container } = render(<GuestVideo config={cfg} />);
    expect(container.querySelector('video')).not.toBeNull();
    expect(screen.getByRole('link', { name: /workspace/i })).not.toBeNull();
  });
});
