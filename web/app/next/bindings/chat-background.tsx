// The chat's «В фоне»: the header's button and the panel at the top right of the stage, over the conversation's
// background tasks (ConvSnapshot.background and its events). A stop goes to the runtime as bg.stop and waits for it.
import { useState } from 'react';
import { settled } from '@/next/bindings/outcome';
import { stopBackground } from '@/next/commands';
import BackgroundPanel from '@/next/features/background/background-panel';
import type { IHeaderBackground } from '@/next/features/header/chat-header';
import type { BackgroundTask, ConvId, MachineId, Provider } from '@/next/protocol/v2';
import { useBackground } from '@/next/stores/conversation';
import { usePresentFlag } from '@/next/ui/presence';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';

const EXIT_MS = 200;

export const useChatBackground = (
  conv: ConvId | null,
  machine: MachineId | null,
  provider: Provider | null,
  now: number,
): { header: IHeaderBackground | null; panel: React.ReactNode } => {
  const tasks = useBackground(conv);
  const [open, setOpen] = useState(false);
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set());
  const shown = open && tasks.length > 0;
  const { mounted, state } = usePresentFlag(shown, EXIT_MS);

  const onStop = (task: BackgroundTask) => {
    if (!conv || !machine) return;
    setStopping((s) => new Set(s).add(task.id));
    void settled(stopBackground(machine, conv, task.id))
      .catch((error: Error) => toast(t('next.bg.stopFailed'), { tone: 'error', description: error.message }))
      .finally(() =>
        setStopping((s) => {
          const next = new Set(s);
          next.delete(task.id);
          return next;
        }),
      );
  };

  const header: IHeaderBackground | null =
    conv && tasks.length > 0
      ? {
          running: tasks.filter((x) => x.status === 'running').length,
          total: tasks.length,
          open: shown,
          onToggle: () => setOpen((v) => !v),
        }
      : null;

  const panel =
    mounted && provider ? (
      <BackgroundPanel
        tasks={tasks}
        state={state}
        now={now}
        stopping={stopping}
        onStop={onStop}
        provider={provider}
      />
    ) : null;

  return { header, panel };
};
