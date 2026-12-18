import { describe, expect, it } from 'vitest';
import { startMessage } from '@/next/features/composer/voice-socket';

describe('the start of a dictation', () => {
  it('names the model the person picked and carries their words', () => {
    const msg = JSON.parse(
      startMessage('ru', { engine: 'openai', words: [{ word: 'Sinopia', heard: ['синопия'] }] }),
    ) as Record<string, unknown>;
    expect(msg).toEqual({
      type: 'start',
      lang: 'ru',
      engine: 'openai',
      dict: [{ word: 'Sinopia', heard: ['синопия'] }],
    });
  });

  it('asks for the text while the person speaks only when the page follows it live', () => {
    const plain = JSON.parse(startMessage('en', { engine: 'chatgpt', words: [] })) as Record<string, unknown>;
    expect(plain).not.toHaveProperty('live');
    const live = JSON.parse(startMessage('en', { engine: 'chatgpt', words: [] }, true)) as Record<string, unknown>;
    expect(live).toMatchObject({ type: 'start', engine: 'chatgpt', live: true });
  });
});
