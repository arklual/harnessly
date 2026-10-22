// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { apiUrl, socketUrl } from '@/runtime/base';

const open = (search: string) => window.history.replaceState(null, '', `/agents/workspace${search}`);

describe('calls of a page opened for one machine', () => {
  afterEach(() => {
    open('');
    document.head.innerHTML = '';
  });

  it('carry the machine of the page address', () => {
    document.head.innerHTML = '<meta name="api-base" content="/agents">';
    open('?runtime=1&machine=dev');
    expect(apiUrl('/api/workspace')).toBe('/agents/api/workspace?machine=dev');
    expect(apiUrl('/api/layout?workspace=ws-1#x')).toBe('/agents/api/layout?workspace=ws-1&machine=dev#x');
    expect(socketUrl('/api/terminal?session=s', { protocol: 'https:', host: 'ai.test' })).toBe(
      'wss://ai.test/agents/api/terminal?session=s&machine=dev',
    );
  });

  it('keep a machine the call names itself', () => {
    open('?machine=dev');
    expect(apiUrl('/api/status?machine=other')).toBe('/api/status?machine=other');
  });

  it('stay as they are on a page without one', () => {
    open('?runtime=1');
    expect(apiUrl('/api/workspace')).toBe('/api/workspace');
  });
});
