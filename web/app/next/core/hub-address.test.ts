// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import * as config from '@/platform/config';
import { hubAddress, hubChatAddress } from './hub-address';

afterEach(() => vi.restoreAllMocks());

const on = (basePath: string, hubUrl: string | null = 'https://hub.example') => {
  const cfg = config.appConfig();
  vi.spyOn(config, 'appConfig').mockReturnValue({ ...cfg, basePath, hubUrl });
};

it('never gives a reader the machine page', () => {
  on('/m/roma-vm');
  expect(hubAddress('/docs/x')).toBe('https://hub.example/agents/docs/x');
  expect(hubChatAddress('/c/tab-1', 'tab-1')).toBe('https://hub.example/agents/?c=agent%3Aroma-vm%3Atab-1');
});

it('keeps the workspace and a standalone runtime as they are', () => {
  on('/agents');
  expect(new URL(hubAddress('/apps/a')).pathname).toBe('/agents/apps/a');
  on('', null);
  expect(new URL(hubChatAddress('/c/tab-1', 'tab-1')).pathname).toBe('/c/tab-1');
});
