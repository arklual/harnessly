// Settings → Accounts, under ChatGPT (HRN-1466): the voice mode on the subscription. Off by default; the line under the
// switch says honestly what the route is.
import { useEffect, useState } from 'react';
import {
  loadVoiceState,
  saveVoiceSettings,
  VOICE_ROUTE,
  type IVoiceState,
} from '@/next/features/voice-live/api';
import { Group, MenuRow, Note, SwitchRow } from '@/next/features/settings/rows';
import { t } from '@/next/i18n';
import type { MachineId } from '@/next/protocol/v2';

const voiceLabel = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

const VoiceLiveSettings = ({ machine }: { machine: MachineId }) => {
  const [state, setState] = useState<IVoiceState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void loadVoiceState(machine)
      .then((st) => live && setState(st))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [machine]);

  if (!state) return null;
  const save = (next: { subscription: boolean; voice: string; model: string }) => {
    setBusy(true);
    saveVoiceSettings(machine, next).then(
      (st) => {
        setState(st);
        setBusy(false);
      },
      () => setBusy(false),
    );
  };

  return (
    <Group title={t('next.chatgpt.voice.group')}>
      <SwitchRow
        label={t('next.chatgpt.voice.switch')}
        hint={t('next.chatgpt.voice.risk')}
        on={state.subscription}
        busy={busy}
        onChange={(on) => save({ subscription: on, voice: state.voice, model: state.model })}
      />
      {state.ready && (
        <MenuRow
          label={t('next.chatgpt.voice.voice')}
          value={state.voice}
          choices={state.voices.map((v) => ({ value: v, label: voiceLabel(v), sub: null }))}
          busy={busy}
          onPick={(v) => save({ subscription: state.subscription, voice: String(v), model: state.model })}
        />
      )}
      {state.route === VOICE_ROUTE.key && <Note>{t('next.chatgpt.voice.byKey')}</Note>}
      {state.subscription && !state.signedIn && !state.hasKey && (
        <Note>{t('next.chatgpt.voice.noLogin')}</Note>
      )}
    </Group>
  );
};

export default VoiceLiveSettings;
