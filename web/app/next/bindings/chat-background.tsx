// The chat's right column: Claude's recap of the session and its background tasks (ConvSnapshot.background and its
// events, and the conversation's recap). It stands on screen by itself when the stage has room beside the chat and the left
// sidebar is folded; the header's button shows it anyway, or takes it away, until the chat is changed. A stop goes to
// the runtime as bg.stop and waits for it.
import { useState } from 'react';
import { settled } from '@/next/bindings/outcome';
import { stopBackground } from '@/next/commands';
import BackgroundPanel from '@/next/features/background/background-panel';
import { useRailRoom } from '@/next/features/background/rail-room';
import type { IHeaderBackground } from '@/next/features/header/chat-header';
import type { BackgroundTask, ConvId, MachineId } from '@/next/protocol/v2';
import { useBackground } from '@/next/stores/conversation';
import { useConversation } from '@/next/stores/conversations';
import { toast } from '@/next/ui/toast';
import { t } from '@/next/i18n';

export const useChatBackground = (
  conv: ConvId | null,
  machine: MachineId | null,
  now: number,
): { header: IHeaderBackground | null; panel: React.ReactNode; show: () => void } => {
  const tasks = useBackground(conv);
  const recap = useConversation(conv)?.recap ?? null;
  // What the person asked of the column in this chat: null leaves it to the room there is.
  const [asked, setAsked] = useState<{ conv: ConvId | null; shown: boolean } | null>(null);
  const [rail, setRail] = useState<HTMLElement | null>(null);
  const [stopping, setStopping] = useState<ReadonlySet<string>>(() => new Set());
  const room = useRailRoom(rail);
  const has = tasks.length > 0 || recap !== null;
  const override = asked && asked.conv === conv ? asked.shown : null;
  const shown = has && (override ?? room);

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
    conv && has
      ? {
          running: tasks.filter((x) => x.status === 'running').length,
          total: tasks.length,
          recap: recap !== null,
          open: shown,
          onToggle: () => setAsked({ conv, shown: !shown }),
        }
      : null;

  const panel = has ? (
    <BackgroundPanel
      ref={setRail}
      tasks={tasks}
      recap={recap}
      shown={shown}
      now={now}
      stopping={stopping}
      onStop={onStop}
    />
  ) : null;

  return { header, panel, show: () => setAsked({ conv, shown: true }) };
};
