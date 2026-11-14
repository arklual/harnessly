// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IVoiceState } from '@/next/features/voice-live/api';
import type { MachineId } from '@/next/protocol/v2';

vi.mock('@/next/i18n', () => ({ t: (key: string) => key }));
const state = vi.hoisted(() => ({ current: null as IVoiceState | null }));
vi.mock('@/next/features/voice-live/api', async (orig) => ({
  ...(await orig<typeof import('@/next/features/voice-live/api')>()),
  loadVoiceState: () => Promise.resolve(state.current),
}));

import VoiceLive from '@/next/features/voice-live/voice-live';
import { spokenResult } from '@/next/bindings/voice-live-agent';
import { addPiece } from '@/next/features/voice-live/use-voice-call';

const base: IVoiceState = {
  subscription: true,
  signedIn: true,
  hasKey: false,
  route: 'subscription',
  ready: true,
  voice: 'cove',
  voices: ['cove'],
  model: 'gpt-live-1.1-codex',
  models: ['gpt-live-1.1-codex'],
};
const machine = 'm1' as MachineId;

const mount = async () => {
  render(<VoiceLive machine={machine} mode="chat" context={() => ''} />);
  await act(async () => {});
};

afterEach(cleanup);

describe('VoiceLive', () => {
  it('has no button while the voice mode is off', async () => {
    state.current = { ...base, subscription: false, route: '', ready: false };
    await mount();
    expect(screen.queryByRole('button', { name: 'next.chatgpt.voice.button' })).toBeNull();
  });

  it('says a Codex sign-in is needed and leads to Settings', async () => {
    state.current = { ...base, signedIn: false, route: '', ready: false };
    await mount();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'next.chatgpt.voice.button' })));
    expect(screen.getByRole('status').textContent).toBe('next.chatgpt.voice.fail.noLogin');
    expect(screen.getByRole('button', { name: 'next.chatgpt.voice.settings' })).toBeTruthy();
  });
});

describe('spokenResult', () => {
  it('drops code and markup and keeps it short', () => {
    expect(
      spokenResult('## Готово\n- поменял **заголовок** в `Главная`\n```js\nx()\n```\n[доска](http://x)'),
    ).toBe('Готово поменял заголовок в Главная доска');
    expect(spokenResult('a'.repeat(2000)).length).toBe(1501);
  });
});

describe('addPiece', () => {
  it('finishes the person’s open line even when the voice already started answering', () => {
    let lines = addPiece([], 'user', 'Поменяй ', false);
    lines = addPiece(lines, 'assistant', 'Пон', false);
    lines = addPiece(lines, 'user', 'Поменяй заголовок', true);
    lines = addPiece(lines, 'assistant', 'ял.', false);
    lines = addPiece(lines, 'assistant', 'Понял.', true);
    expect(lines).toEqual([
      { role: 'user', text: 'Поменяй заголовок', done: true },
      { role: 'assistant', text: 'Понял.', done: true },
    ]);
  });
});
