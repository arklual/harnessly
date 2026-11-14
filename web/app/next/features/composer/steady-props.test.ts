import { createElement, createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SteadyProps } from '@/next/features/composer/steady-props';

describe('the props the window’s field draws', () => {
  it('do not change when a screen only makes its handlers and small objects anew', () => {
    const steady = new SteadyProps({ value: 'hi', onChange: () => 1, picker: { model: 'k3', onChange: () => 2 } });
    const shown = steady.value;
    expect(steady.update({ value: 'hi', onChange: () => 1, picker: { model: 'k3', onChange: () => 2 } })).toBe(false);
    expect(steady.value).toBe(shown);
  });

  it('call the screen’s newest handler, nested ones too', () => {
    const first = vi.fn();
    const newest = vi.fn();
    const nestedNewest = vi.fn();
    const steady = new SteadyProps({ onSubmit: first, picker: { onChange: vi.fn() } });
    steady.update({ onSubmit: newest, picker: { onChange: nestedNewest } });
    steady.value.onSubmit();
    steady.value.picker.onChange('x');
    expect(first).not.toHaveBeenCalled();
    expect(newest).toHaveBeenCalled();
    expect(nestedNewest).toHaveBeenCalledWith('x');
  });

  it('change when what the field shows changes', () => {
    const steady = new SteadyProps<{ value: string; quotes: { id: string }[]; onMic?: () => void }>({
      value: 'a',
      quotes: [{ id: '1' }],
    });
    expect(steady.update({ value: 'a', quotes: [{ id: '1' }, { id: '2' }] })).toBe(true);
    expect(steady.update({ value: 'b', quotes: [{ id: '1' }, { id: '2' }] })).toBe(true);
    expect(steady.update({ value: 'b', quotes: [{ id: '1' }, { id: '2' }], onMic: () => undefined })).toBe(true);
  });

  it('keep a ref the screen’s own and an element by identity', () => {
    const ref = createRef<HTMLTextAreaElement>();
    const steady = new SteadyProps({ inputRef: ref, tools: createElement('b') });
    expect(steady.value.inputRef).toBe(ref);
    expect(steady.update({ inputRef: ref, tools: createElement('b') })).toBe(true);
  });
});
