// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModelPicker from '@/next/features/composer/model-picker';
import { withModel, type IModelChoice, type IPickerAgent } from '@/next/features/composer/agents';
import type { AgentModel, Effort } from '@/next/protocol/v2';

// The wide window: the picker is a popover over the field, not the phone's sheet.
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const levels: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const opus: AgentModel = {
  id: 'opus',
  label: 'Opus 5.5',
  hint: '',
  efforts: levels,
  defaultEffort: 'medium',
  ultracode: true,
};
const sonnet: AgentModel = {
  id: 'sonnet',
  label: 'Sonnet 5.5',
  hint: '',
  efforts: levels,
  defaultEffort: 'medium',
  ultracode: true,
};
const haiku: AgentModel = { id: 'haiku', label: 'Haiku 4.5', hint: '', efforts: [], defaultEffort: null };

const agent: IPickerAgent = {
  provider: 'claude',
  name: 'Claude Code',
  short: 'Claude',
  models: [opus, sonnet, haiku],
  canSwitch: true,
  available: true,
  status: 'ready',
};

const choice = (over: Partial<IModelChoice> = {}): IModelChoice => ({
  provider: 'claude',
  model: 'opus',
  effort: 'medium',
  ultracode: false,
  ...over,
});

const open = (value: IModelChoice, onChange = vi.fn(), offersUltracode?: boolean) => {
  const view = render(
    <ModelPicker
      value={value}
      agents={[agent]}
      locked
      onChange={onChange}
      offersUltracode={offersUltracode}
    />,
  );
  const pill = view.container.querySelector<HTMLButtonElement>('.hx-model');
  if (!pill) throw new Error('no pill');
  act(() => pill.click());
  return { view, pill, onChange };
};

describe('ultracode in the picker', () => {
  it('is a switch of its own under the slider on a model that runs it, and turns on keeping the depth', () => {
    const { view, onChange } = open(choice());
    const toggle = view.getByRole('switch', { name: 'Ultracode' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(view.container.querySelector('.hx-picker__ultra-hint')?.textContent).toBe(
      'Subagents on every task',
    );
    expect(view.container.querySelector('.hx-picker__ultra')?.getAttribute('title')).toBe(
      'Dynamic workflows with subagents on every task',
    );
    act(() => toggle.click());
    expect(onChange).toHaveBeenCalledWith(choice({ ultracode: true }));
  });

  it('is not offered on a model without it, nor where the start does not take the mode', () => {
    expect(open(choice({ model: 'haiku', effort: null })).view.queryByRole('switch')).toBeNull();
    cleanup();
    const { view, pill } = open(choice({ ultracode: true }), vi.fn(), false);
    expect(view.queryByRole('switch')).toBeNull();
    expect(pill.dataset.ultracode).toBeUndefined();
  });

  it('marks the pill apart from «model · depth», which reads as before', () => {
    const { pill } = open(choice({ ultracode: true }));
    expect(pill.dataset.ultracode).toBe('true');
    expect(pill.querySelector('.hx-model__ultra')?.getAttribute('aria-label')).toBe('Ultracode');
    expect(pill.querySelector('.hx-model__name')?.textContent).toBe('Opus 5.5');
    expect(pill.querySelector('.hx-model__effort')?.textContent).toBe('Medium');
    cleanup();
    expect(open(choice()).pill.dataset.ultracode).toBeUndefined();
  });

  it('leaves the depth a slider of the model’s stops, whatever the mode', () => {
    const { view, onChange } = open(choice({ ultracode: true }));
    const slider = view.getByRole('slider');
    const stops = slider.querySelectorAll<HTMLElement>('.hx-effort__stop');
    expect(stops).toHaveLength(levels.length);
    expect(stops[0].style.getPropertyValue('--k')).toBe('0');
    expect(stops[2].style.getPropertyValue('--k')).toBe('0.5');
    expect(stops[4].style.getPropertyValue('--k')).toBe('1');
    expect(slider.style.getPropertyValue('--p')).toBe('0.25');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(choice({ effort: 'high', ultracode: true }));
  });

  it('keeps the mode on to a model that runs it and drops it on one that does not', () => {
    const on = choice({ ultracode: true });
    expect(withModel(on, agent, sonnet).ultracode).toBe(true);
    expect(withModel(on, agent, haiku)).toEqual({
      provider: 'claude',
      model: 'haiku',
      effort: null,
      ultracode: false,
    });
  });
});
