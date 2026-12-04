// «Проверка машины» of «General»: only what is not in order on the machine, each with what was seen, the command that
// puts it right and a button that copies it; «Исправить» where the runtime can do it itself without root. Nothing is
// drawn while everything is in order.
import { Group, SetButton, Spin } from '@/next/features/settings/rows';
import {
  installActionOfCheck,
  isKnownCheck,
  type IMachineCheck,
} from '@/next/features/settings/machine-checks';
import { t } from '@/next/i18n';

export interface IChecksGroupProps {
  checks: readonly IMachineCheck[];
  /** The check whose fix runs now. */
  fixing: string | null;
  installingIds?: ReadonlySet<string>;
  onCopy: (command: string) => void;
  onFix: (id: string) => void;
  onInstall?: (id: string, fallbackCommand?: string) => void;
}

const label = (c: IMachineCheck) => (isKnownCheck(c.id) ? t(`next.settings.checks.${c.id}`) : c.title);
const hint = (c: IMachineCheck) => (isKnownCheck(c.id) ? t(`next.settings.checks.${c.id}.hint`) : null);

const CheckRow = ({
  check,
  fixing,
  installingIds,
  onCopy,
  onFix,
  onInstall,
}: { check: IMachineCheck } & Omit<IChecksGroupProps, 'checks'>) => {
  const act = installActionOfCheck(check);
  const installId = act?.kind === 'install' ? act.id : null;
  const busy = fixing === check.id || Boolean(installId && installingIds?.has(installId));
  const why = hint(check);
  return (
    <div className="hx-set__row hx-check" data-busy={busy || undefined} aria-busy={busy || undefined}>
      <div className="hx-set__row-text">
        <span className="hx-set__row-label">{label(check)}</span>
        {why && <span className="hx-set__row-hint">{why}</span>}
        {check.detail && <span className="hx-set__row-hint hx-check__seen">{check.detail}</span>}
        {check.fixCommand && <code className="hx-check__cmd">{check.fixCommand}</code>}
      </div>
      <Spin />
      <div className="hx-check__acts">
        {check.fixable && (
          <SetButton tone="primary" busy={busy} disabled={fixing !== null} onClick={() => onFix(check.id)}>
            {t('next.settings.checks.fix')}
          </SetButton>
        )}
        {!check.fixable && installId && onInstall && (
          <SetButton
            tone="primary"
            icon="download"
            busy={busy}
            disabled={busy}
            onClick={() => onInstall(installId, check.fixCommand)}
          >
            {busy ? t('next.settings.installing') : t('next.settings.install')}
          </SetButton>
        )}
        {check.fixCommand && (
          <SetButton tone="ghost" icon="copy" onClick={() => onCopy(check.fixCommand)}>
            {t('next.settings.checks.copy')}
          </SetButton>
        )}
      </div>
    </div>
  );
};

const ChecksGroup = ({ checks, fixing, installingIds, onCopy, onFix, onInstall }: IChecksGroupProps) => {
  const failing = checks.filter((c) => !c.ok);
  if (failing.length === 0) return null;
  return (
    <Group title={t('next.settings.checks.title')} foot={t('next.settings.checks.foot')}>
      {failing.map((check) => (
        <CheckRow
          key={check.id}
          check={check}
          fixing={fixing}
          installingIds={installingIds}
          onCopy={onCopy}
          onFix={onFix}
          onInstall={onInstall}
        />
      ))}
    </Group>
  );
};

export default ChecksGroup;
