import { describe, expect, it } from 'vitest';
import { frameDocument, FRAME_SANDBOX, isFrameHeight, policyOf } from '@/next/features/chat/html-doc';

describe('the sandbox of an HTML answer', () => {
  it('never shares the page origin and grants no way out', () => {
    const grants = FRAME_SANDBOX.split(/\s+/);
    expect(grants).toEqual(['allow-scripts']);
    for (const bad of [
      'allow-same-origin',
      'allow-top-navigation',
      'allow-popups',
      'allow-forms',
      'allow-modals',
    ])
      expect(grants).not.toContain(bad);
  });

  it("allows no network: nothing but inline styles, data pictures and the page's own script by nonce", () => {
    const policy = policyOf('abc');
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'nonce-abc'");
    expect(policy).not.toMatch(/connect-src|http|\*/);
    expect(policy).toContain("form-action 'none'");
  });

  it('puts the policy before anything the agent wrote', () => {
    const doc = frameDocument('<script>fetch("/api")</script><p>hi</p>', {
      key: 'k',
      nonce: 'n0nce',
      fit: true,
    });
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('fetch("/api")'));
    // The only script that carries the nonce is ours; the agent's has none.
    expect(doc.match(/<script nonce="n0nce">/g)).toHaveLength(1);
    expect(doc).toContain('<script>fetch("/api")</script>');
  });

  it('reports no height when the frame fills the viewer', () => {
    const doc = frameDocument('<p>x</p>', { key: 'k', nonce: 'n', fit: false });
    expect(doc).not.toContain('postMessage');
  });

  it("listens only to its own frame's height message", () => {
    expect(isFrameHeight({ hxFrame: 'k', height: 120 }, 'k')).toBe(true);
    expect(isFrameHeight({ hxFrame: 'other', height: 120 }, 'k')).toBe(false);
    expect(isFrameHeight({ hxFrame: 'k', height: '120' }, 'k')).toBe(false);
    expect(isFrameHeight({ hxFrame: 'k', height: Infinity }, 'k')).toBe(false);
    expect(isFrameHeight(null, 'k')).toBe(false);
  });
});
