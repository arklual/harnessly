import { describe, expect, it } from 'vitest';
import { pickedLabel, readBridgeMessage } from '@/next/features/designly/page-bridge';

const picked = {
  type: 'tk:picked',
  selector: 'main > h1',
  tag: 'h1',
  text: 'Куда сходить',
  rect: { x: 10, y: 20, width: 300, height: 40 },
  component: { name: 'Hero' },
  outerHTML: '<h1>…</h1>',
};

describe('readBridgeMessage', () => {
  it('reads a pick with only the fields the design uses', () => {
    expect(readBridgeMessage(picked)).toEqual({
      k: 'picked',
      picked: {
        selector: 'main > h1',
        tag: 'h1',
        text: 'Куда сходить',
        rect: { x: 10, y: 20, width: 300, height: 40 },
        component: 'Hero',
        html: '<h1>…</h1>',
      },
    });
  });

  it('reads hello and the end of a pick', () => {
    expect(readBridgeMessage({ type: 'tk:hello', nonce: 'x' })).toEqual({ k: 'hello' });
    expect(readBridgeMessage({ type: 'tk:pick', on: false })).toEqual({ k: 'pick-off' });
    expect(readBridgeMessage({ type: 'tk:pick', on: true })).toBeNull();
  });

  it('reads where the page was scrolled to', () => {
    expect(readBridgeMessage({ type: 'tk:scroll', y: 240 })).toEqual({ k: 'scroll', y: 240 });
    expect(readBridgeMessage({ type: 'tk:scroll', y: -3 })).toEqual({ k: 'scroll', y: 0 });
    expect(readBridgeMessage({ type: 'tk:scroll', y: '240' })).toBeNull();
    expect(readBridgeMessage({ type: 'tk:scroll' })).toBeNull();
  });

  it('drops what is not the bridge or is malformed', () => {
    expect(readBridgeMessage(null)).toBeNull();
    expect(readBridgeMessage('tk:picked')).toBeNull();
    expect(readBridgeMessage({ ...picked, rect: { x: '1', y: 2, width: 3, height: 4 } })).toBeNull();
    expect(readBridgeMessage({ ...picked, selector: 42 })).toBeNull();
  });

  it('clips the page words', () => {
    const long = readBridgeMessage({ ...picked, text: 'а'.repeat(500), selector: 's'.repeat(900) });
    expect(long?.k === 'picked' && long.picked.text.length).toBe(120);
    expect(long?.k === 'picked' && long.picked.selector.length).toBe(512);
  });
});

describe('pickedLabel', () => {
  const base = { selector: 'b', tag: 'span', rect: { x: 0, y: 0, width: 1, height: 1 }, html: '' };
  it('prefers the words, then a meaningful component, then the tag', () => {
    expect(pickedLabel({ ...base, text: 'Билеты', component: 'Tickets' })).toBe('Билеты');
    expect(pickedLabel({ ...base, text: '', component: 'Tickets' })).toBe('Tickets');
    expect(pickedLabel({ ...base, text: '', component: 'c_' })).toBe('<span>');
  });
});
