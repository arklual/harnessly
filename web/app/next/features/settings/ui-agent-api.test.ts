import { describe, expect, it } from 'vitest';
import { readUIFrames, routeOfPlace, uiPlaces, UI_EVENT } from '@/next/features/settings/ui-agent-api';
import { pinLocale } from '@/next/i18n';

pinLocale('ru');

describe('the window agent', () => {
  it('leads a place to its route and knows no other', () => {
    expect(routeOfPlace('settings/plugins')).toEqual({ kind: 'settings', section: 'plugins' });
    expect(routeOfPlace('settings/general#enter')).toEqual({ kind: 'settings', section: 'general' });
    expect(routeOfPlace('review')).toEqual({ kind: 'review' });
    expect(routeOfPlace('settings/nowhere')).toBeNull();
    expect(routeOfPlace('https://example.com')).toBeNull();
  });

  it('names the places it is shown, without the hidden sections', () => {
    const places = uiPlaces(['extensions']);
    expect(places.find((p) => p.id === 'settings/plugins')?.title).toBe('Настройки → Плагины');
    expect(places.some((p) => p.id === 'settings/extensions')).toBe(false);
    expect(places.some((p) => p.id.startsWith('settings/general#'))).toBe(true);
  });

  it('reads the action before the words', () => {
    const { events, rest } = readUIFrames(
      'event: action\ndata: {"kind":"go","place":"settings/plugins","label":"Плагины"}\n\n' +
        'event: delta\ndata: {"text":"Открыл"}\n\n' +
        'event: action\ndata: {"kind":"confirm","key":"k","value":"off","label":"Выкл","title":"T","was":"Вкл"}\n\n' +
        'event: done\ndata: {"text":"Открыл."}\n\nevent: del',
    );
    expect(events.map((e) => e.type)).toEqual([UI_EVENT.go, UI_EVENT.delta, UI_EVENT.confirm, UI_EVENT.done]);
    expect(rest).toBe('event: del');
  });
});
