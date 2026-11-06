import { describe, expect, it } from 'vitest';
import { offerFor, reportsOf } from '@/next/features/app-views/page-tools';

const offer = (app: string, tools: string[], context?: unknown) => ({
  app,
  tools: tools.map((name) => ({ name, description: '' })),
  context,
  invoke: () => undefined,
});

describe('page tools of a chat (HRN-808)', () => {
  it('reports one entry per app, the tools of all its frames once, and drops an app that offers nothing', () => {
    const r = reportsOf([
      offer('acme.a', ['fill']),
      offer('acme.a', ['fill', 'send'], { step: 2 }),
      offer('acme.b', []),
    ]);
    expect(r).toEqual([
      {
        app: 'acme.a',
        tools: [
          { name: 'fill', description: '' },
          { name: 'send', description: '' },
        ],
        context: { step: 2 },
      },
    ]);
  });

  it('sends a call to the newest frame of the app that offers the tool', () => {
    const offers: [string, ReturnType<typeof offer>][] = [
      ['f1', offer('acme.a', ['fill'])],
      ['f2', offer('acme.a', ['fill'])],
      ['f3', offer('acme.b', ['fill'])],
    ];
    expect(offerFor(offers, { app: 'acme.a', tool: 'fill' })?.[0]).toBe('f2');
    expect(offerFor(offers, { app: 'acme.a', tool: 'send' })).toBeNull();
  });
});
