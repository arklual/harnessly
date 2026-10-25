// The «Модели» page on a machine: what the runtime has of the vendors' keys, and the three things a person does with
// one (save, delete, check). The list changes only from the runtime's answers, so a failure leaves it where it was.
import { useCallback, useEffect, useState } from 'react';
import { pageText } from '@/next/bindings/outcome';
import {
  deleteProviderKey,
  loadProviders,
  putProviderKey,
  testProvider,
} from '@/next/features/providers/api';
import ModelsSection from '@/next/features/providers/models-section';
import type { IPresetState, PresetId, TestState } from '@/next/features/providers/model';
import { Note } from '@/next/features/settings/rows';
import { t } from '@/next/i18n';
import type { Feature, MachineId } from '@/next/protocol/v2';
import { hasFeature } from '@/next/stores/machines';
import { Button } from '@/next/ui/button';
import { Skeleton } from '@/next/ui/skeleton';

/** The capability of a runtime that connects the extra vendors. */
const PROFILES_FEATURE = 'profiles' as Feature;

type TState = { k: 'loading' } | { k: 'failed'; text: string } | { k: 'ready'; presets: IPresetState[] };

/** The presets of a machine and the actions on them; the first-run step uses the same hook. */
export const useProviders = (machine: MachineId, enabled = true) => {
  const supported = hasFeature(machine, PROFILES_FEATURE);
  const [state, setState] = useState<TState>({ k: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || !supported) return;
    let live = true;
    void loadProviders(machine).then((res) => {
      if (!live) return;
      if ('ok' in res) setState({ k: 'ready', presets: res.value });
      else setState((now) => (now.k === 'ready' ? now : { k: 'failed', text: pageText(res) }));
    });
    return () => {
      live = false;
    };
  }, [enabled, supported, machine, attempt]);

  const change = useCallback((preset: PresetId, patch: Partial<IPresetState>) => {
    setState((now) =>
      now.k !== 'ready'
        ? now
        : {
            k: 'ready',
            presets: now.presets.some((p) => p.id === preset)
              ? now.presets.map((p) => (p.id === preset ? { ...p, ...patch } : p))
              : now.presets,
          },
    );
  }, []);

  const onSave = useCallback(
    async (preset: PresetId, key: string): Promise<string | null> => {
      const res = await putProviderKey(machine, preset, key);
      if (!('ok' in res)) return t('next.providers.saveFailed');
      change(preset, { configured: res.value.configured, tail: res.value.tail });
      return null;
    },
    [machine, change],
  );
  const onRemove = useCallback(
    async (preset: PresetId): Promise<string | null> => {
      const res = await deleteProviderKey(machine, preset);
      if (!('ok' in res)) return t('next.providers.removeFailed');
      change(preset, { configured: false, tail: null });
      return null;
    },
    [machine, change],
  );
  const onTest = useCallback(
    async (preset: PresetId): Promise<TestState> => {
      const res = await testProvider(machine, preset);
      if ('ok' in res) return res.value;
      return { k: 'failed', reason: 'network', message: null };
    },
    [machine],
  );
  const retry = useCallback(() => {
    setState({ k: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  const view: TState = enabled && !supported ? { k: 'failed', text: t('next.providers.unsupported') } : state;
  return { state: view, supported, onSave, onRemove, onTest, retry };
};

export const ModelsPage = ({ machine }: { machine: MachineId }) => {
  const { state, onSave, onRemove, onTest, retry } = useProviders(machine);
  if (state.k === 'failed')
    return (
      <Note>
        <p>{state.text}</p>
        <Button size="sm" icon="rotate-ccw" onClick={retry}>
          {t('next.settings.retry')}
        </Button>
      </Note>
    );
  if (state.k === 'loading') return <Skeleton className="hx-set__sk" />;
  return <ModelsSection states={state.presets} onSave={onSave} onRemove={onRemove} onTest={onTest} />;
};
