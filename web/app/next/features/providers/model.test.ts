import { describe, expect, it } from 'vitest';
import {
  defaultPreset,
  isKeyShape,
  presetsOfVendor,
  vendorOf,
  type IPresetState,
} from '@/next/features/providers/model';

const on = (id: IPresetState['id'], vendor: IPresetState['vendor']): IPresetState => ({
  id,
  vendor,
  configured: true,
  tail: '…3456',
});

describe('presets', () => {
  it('knows the vendor of each preset', () => {
    expect(vendorOf('kimi-code')).toBe('kimi');
    expect(vendorOf('glm-cn')).toBe('glm');
    expect(vendorOf('xai')).toBe('grok');
  });

  it('lists the presets of a vendor in their order, not connected where the runtime said nothing', () => {
    const list = presetsOfVendor('kimi', [on('kimi-code', 'kimi')]);
    expect(list.map((p) => [p.id, p.configured])).toEqual([
      ['kimi', false],
      ['kimi-code', true],
    ]);
  });

  it('opens a card on the preset that has a key, else on the first', () => {
    expect(defaultPreset('kimi', [on('kimi-code', 'kimi')])).toBe('kimi-code');
    expect(defaultPreset('glm', [])).toBe('glm');
  });
});

describe('a key as typed', () => {
  it('takes a long key without spaces and refuses a short one or one with spaces in it', () => {
    expect(isKeyShape('sk-test-1234567890')).toBe(true);
    expect(isKeyShape('sk-123')).toBe(false);
    expect(isKeyShape('sk-test 1234567890')).toBe(false);
  });
});
