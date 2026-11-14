// @vitest-environment jsdom
// HRN-1362: a screen's agent is written to in the chat's own field. Before the screen has a chat the first message
// makes it by the host's `start` and goes to it after the screen's brief; while the chat runs the field is its dock.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/next/bindings/use-limits', () => ({ useAgentLimits: () => null }));
vi.mock('@/next/bindings/use-context-window', () => ({ useContextWindow: () => null }));

import ScreenComposer, { type TScreenChat } from '@/next/bindings/screen-composer';
import { hub } from '@/next/core/realtime/hub';
import { FakeRuntime } from '@/next/core/testing/fake-runtime';
import { bootFake, useFakeTime } from '@/next/core/testing/setup';
import { t } from '@/next/i18n';
import type { ConvId, MachineId } from '@/next/protocol/v2';
import { draftsStore, type ScreenDraftKey } from '@/next/stores/drafts';

const CONV = 'tab-k3Jx9QmZ' as ConvId;
const DRAFT: ScreenDraftKey = 'screen:test';
const BRIEF = 'Ты агент экрана настроек.';

let rt: FakeRuntime;
let machine: MachineId;

const field = () => screen.getByRole('textbox', { name: t('next.composer.label') }) as HTMLTextAreaElement;
const sends = () => rt.commands.filter((c) => c.op === 'send');
const soon = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(50);
  });

const mount = (conv: ConvId | null, start: () => Promise<TScreenChat>) => {
  const on = { starting: vi.fn(), started: vi.fn(), failed: vi.fn() };
  render(
    <ScreenComposer
      machine={machine}
      conv={conv}
      draft={DRAFT}
      placeholder="Что поменять в настройках?"
      brief={BRIEF}
      start={start}
      onStarting={on.starting}
      onStarted={on.started}
      onFailed={on.failed}
    />,
  );
  return on;
};

beforeEach(async () => {
  useFakeTime();
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  rt = new FakeRuntime();
  ({ m: machine } = await bootFake({ rt }));
});
afterEach(() => {
  cleanup();
  hub.stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the field of a screen without a chat yet', () => {
  it('is the chat field, with what a chat field attaches', () => {
    mount(null, () => Promise.resolve({ id: CONV }));
    expect(field().placeholder).toBe('Что поменять в настройках?');
    expect(screen.getByRole('button', { name: t('next.plus.label') })).toBeTruthy();
  });

  it('makes the chat by the host on the first message and sends the words after the brief', async () => {
    const start = vi.fn(() => Promise.resolve<TScreenChat>({ id: CONV }));
    const on = mount(null, start);
    fireEvent.change(field(), { target: { value: 'выключи подсказки' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    await soon();
    expect(on.starting).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(sends()).toHaveLength(1);
    expect(sends()[0].body).toMatchObject({ conversationId: CONV, text: `${BRIEF}\n\nвыключи подсказки` });
    expect(on.started).toHaveBeenCalledWith(CONV);
    expect(draftsStore.has(DRAFT)).toBe(false);
  });

  it('keeps what was typed and says why when no chat was made', async () => {
    const on = mount(null, () => Promise.resolve({ failure: 'Агент не запустился.' }));
    fireEvent.change(field(), { target: { value: 'выключи подсказки' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    await soon();
    expect(on.failed).toHaveBeenCalledWith('Агент не запустился.');
    expect(on.started).not.toHaveBeenCalled();
    expect(sends()).toHaveLength(0);
    expect(field().value).toBe('выключи подсказки');
  });
});

describe('the field of a screen whose chat runs', () => {
  it('is that chat: a message goes to it as it is, and no other chat is made', async () => {
    const start = vi.fn(() => Promise.resolve<TScreenChat>({ id: 'tab-other' as ConvId }));
    mount(CONV, start);
    expect(field().placeholder).toBe('Что поменять в настройках?');
    fireEvent.change(field(), { target: { value: 'и уведомления тоже' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    await soon();
    expect(start).not.toHaveBeenCalled();
    expect(sends()).toHaveLength(1);
    expect(sends()[0].body).toMatchObject({ conversationId: CONV, text: 'и уведомления тоже' });
  });
});
