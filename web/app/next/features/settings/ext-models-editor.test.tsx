// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import ExtModelsEditor, {
  modelRowsOf,
  modelsDirty,
  modelsOf,
  type IModelRow,
} from '@/next/features/settings/ext-models-editor';
import type { IExtModel } from '@/next/features/settings/ext-providers-api';
import { smartChoices } from '@/next/features/settings/smart-section';
import { pinLocale } from '@/next/i18n';

beforeAll(() => pinLocale('en'));
afterEach(cleanup);

const kept: IExtModel[] = [{ id: 'deepseek-chat', label: 'deepseek-chat', efforts: [], defaultEffort: '' }];

const Harness = ({ onRows }: { onRows: (rows: readonly IModelRow[]) => void }) => {
  const [rows, setRows] = useState(modelRowsOf(kept));
  return (
    <ExtModelsEditor
      rows={rows}
      readOnly={false}
      disabled={false}
      onChange={(next) => {
        setRows(next);
        onRows(next);
      }}
    />
  );
};

describe('the models of a provider', () => {
  it('adds a model by hand with its name and levels, and marks a listed one the person named', () => {
    let rows: readonly IModelRow[] = [];
    render(<Harness onRows={(next) => (rows = next)} />);
    fireEvent.change(screen.getAllByLabelText('Name')[0], { target: { value: 'DeepSeek V4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add a model' }));
    fireEvent.change(screen.getByLabelText('Model id'), { target: { value: 'deepseek reasoner' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'High' })[1]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Low' })[1]);
    const models = modelsOf(rows);
    expect(models).toEqual([
      { id: 'deepseek-chat', label: 'DeepSeek V4', efforts: [], defaultEffort: '', edited: true },
      {
        id: 'deepseekreasoner',
        label: 'deepseekreasoner',
        efforts: ['low', 'high'],
        defaultEffort: '',
        manual: true,
        edited: false,
      },
    ]);
    expect(modelsDirty(rows, kept)).toBe(true);
    expect(modelsDirty(modelRowsOf(kept), kept)).toBe(false);
  });

  it('offers a model of a smart feature at each of its levels', () => {
    const { choices } = smartChoices(
      { id: 'f', title: 'F', description: '', live: true, agents: false, choice: null, failure: null },
      [{ id: 'ds', name: 'DeepSeek', models: [{ id: 'r1', label: 'R1', efforts: ['low', 'high'] }] }],
      { claude: [], codex: [] },
    );
    expect(choices.map((c) => c.value)).toEqual([null, 'ds/r1', 'ds/r1#low', 'ds/r1#high']);
    expect(choices[3]?.label).toBe('DeepSeek · R1 · High');
  });
});
