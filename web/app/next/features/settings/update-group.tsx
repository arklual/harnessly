// «Обновления» of «General» on a machine a hub carries: whether its programs are the hub's latest, a button that checks
// and updates now, and — where the machine cannot replace its own programs (a system install, a container) — the
// command that does it from the machine's shell.
import { Group, Row, SetButton } from '@/next/features/settings/rows';
import type { IMachineUpdate } from '@/next/features/update/machine-update';
import { t } from '@/next/i18n';

export interface IUpdateGroupProps {
  update: IMachineUpdate;
  /** The button was pressed and the machine has not answered yet. */
  busy: boolean;
  onUpdate: () => void;
  onCopy: () => void;
}

const stateText = (u: IMachineUpdate, busy: boolean): string => {
  if (busy || u.applying) return t('next.settings.update.applying');
  if (u.error) return t('next.settings.update.failed', { error: u.error });
  if (!u.checked) return t('next.settings.update.unknown');
  if (u.upToDate) return t('next.settings.update.latest');
  return t('next.settings.update.available');
};

const UpdateGroup = ({ update, busy, onUpdate, onCopy }: IUpdateGroupProps) => (
  <Group
    title={t('next.settings.update.title')}
    foot={update.mode === 'auto' ? t('next.settings.update.autoFoot') : t('next.settings.update.manualFoot')}
  >
    <Row type="link" label={stateText(update, busy)} hint={null}>
      {update.mode === 'auto' && (
        <SetButton
          tone={update.checked && !update.upToDate ? 'primary' : 'ghost'}
          busy={busy || update.applying}
          disabled={busy || update.applying}
          onClick={onUpdate}
        >
          {update.checked && !update.upToDate ? t('next.settings.update.now') : t('next.settings.update.check')}
        </SetButton>
      )}
    </Row>
    {update.mode === 'manual' && (
      <Row type="link" label={t('next.settings.update.command')} hint={update.command}>
        <SetButton tone="ghost" icon="copy" onClick={onCopy}>
          {t('next.settings.update.copy')}
        </SetButton>
      </Row>
    )}
  </Group>
);

export default UpdateGroup;
