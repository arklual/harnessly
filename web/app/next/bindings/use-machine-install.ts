// Shared hook for one-click installing missing agent CLIs (`install:claude`, `install:codex`, `install:antigravity`),
// basepkg tools (`install:chrome`, `install:ffmpeg`, `install:tmux`, …) and fixable checks on a machine.
import { useCallback, useState } from 'react';
import {
  extractManualCommand,
  installMachineItem,
  type IMachineCheck,
} from '@/next/features/settings/machine-checks';
import { t } from '@/next/i18n';
import type { MachineId } from '@/next/protocol/v2';
import { toast } from '@/next/ui/toast';

export interface IMachineInstallHandle {
  installing: ReadonlySet<string>;
  errors: Readonly<Record<string, string>>;
  install: (
    id: string,
    opts?: { fallbackCommand?: string; onDone?: (checks: IMachineCheck[]) => void },
  ) => Promise<boolean>;
}

export const useMachineInstall = (machine: MachineId): IMachineInstallHandle => {
  const [installing, setInstalling] = useState<ReadonlySet<string>>(() => new Set());
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});

  const install = useCallback(
    async (
      id: string,
      opts?: { fallbackCommand?: string; onDone?: (checks: IMachineCheck[]) => void },
    ): Promise<boolean> => {
      setInstalling((prev) => new Set(prev).add(id));
      setErrors((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      const res = await installMachineItem(machine, id);
      setInstalling((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      if (res.ok) {
        toast(t('next.settings.installed'));
        opts?.onDone?.(res.checks);
        return true;
      }
      const cmd = extractManualCommand(res.error) ?? opts?.fallbackCommand ?? null;
      if (cmd && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(cmd).then(
          () => toast(t('next.settings.installCopied'), { tone: 'error' }),
          () => toast(res.error || t('next.settings.failed'), { tone: 'error' }),
        );
      } else {
        toast(res.error || t('next.settings.failed'), { tone: 'error' });
      }
      setErrors((prev) => ({ ...prev, [id]: res.error || t('next.settings.failed') }));
      return false;
    },
    [machine],
  );

  return { installing, errors, install };
};
