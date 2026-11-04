import { describe, expect, it } from 'vitest';
import { hostOf } from '@/next/features/settings/browser-agent-group';

describe('a site to block for the agent', () => {
  it('is a host, typed with or without the rest of an address', () => {
    expect(hostOf('Bank.Example.com')).toBe('bank.example.com');
    expect(hostOf('https://bank.example.com/login?x=1')).toBe('bank.example.com');
    expect(hostOf('  ')).toBeNull();
    expect(hostOf('bank')).toBeNull();
    expect(hostOf('not a host')).toBeNull();
  });
});
