import { describe, expect, it } from 'vitest';
import { readUIFrames, settingPlaces, UI_EVENT } from '@/next/features/settings/ui-agent-api';
import { pinLocale } from '@/next/i18n';

pinLocale('ru');

describe('the window agent', () => {
  it("names the settings by their pages, at their section's path, without the hidden ones", () => {
    const places = settingPlaces(['voice']);
    const enter = places.find((p) => p.title === 'Основные → Enter отправляет');
    expect(enter?.id).toBe('/settings/general');
    expect(places.some((p) => p.id === '/settings/voice')).toBe(false);
  });

  it('reads the action before the words', () => {
    const { events, rest } = readUIFrames(
      'event: action\ndata: {"kind":"go","place":"/settings/plugins","label":"Плагины"}\n\n' +
        'event: delta\ndata: {"text":"Открыл"}\n\n' +
        'event: action\ndata: {"kind":"confirm","key":"k","value":"off","label":"Выкл","title":"T","was":"Вкл"}\n\n' +
        'event: done\ndata: {"text":"Открыл."}\n\nevent: del',
    );
    expect(events.map((e) => e.type)).toEqual([UI_EVENT.go, UI_EVENT.delta, UI_EVENT.confirm, UI_EVENT.done]);
    expect(rest).toBe('event: del');
  });
});
