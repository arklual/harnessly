// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { pinPage, pinsOf, resetPinsMemory, unpinPage, visitPage } from '@/next/stores/browser-pins';
import { DEFAULT_PINS } from '@/next/features/pane/pins';

beforeEach(() => {
  window.localStorage.clear();
  resetPinsMemory();
});

describe('browser pins store', () => {
  it('starts a person with the defaults', () => {
    expect(pinsOf('ann@example.org').pins).toEqual(DEFAULT_PINS);
    expect(pinsOf('ann@example.org').visits).toEqual([]);
  });

  it('keeps a pin after a reload, for that person only', () => {
    pinPage('ann@example.org', { text: 'stand-1.preview.ticksly.ru', name: 'Stand' });
    resetPinsMemory();
    expect(pinsOf('ann@example.org').pins.map((p) => p.text)).toContain('stand-1.preview.ticksly.ru');
    expect(pinsOf('bob@example.org').pins).toEqual(DEFAULT_PINS);
  });

  it('keeps a removed default removed', () => {
    unpinPage('ann@example.org', 'my.test.ticksly.ru');
    resetPinsMemory();
    expect(pinsOf('ann@example.org').pins.map((p) => p.text)).not.toContain('my.test.ticksly.ru');
  });

  it('remembers visits, the latest first', () => {
    visitPage('ann@example.org', 'a.org');
    visitPage('ann@example.org', 'b.org');
    resetPinsMemory();
    expect(pinsOf('ann@example.org').visits).toEqual(['b.org', 'a.org']);
  });
});
