import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Icon from '@/next/ui/icon';
import { t } from '@/next/i18n';
import { PENDING, type TPending } from '@/next/ui/use-pending-list';
import { MACHINE_HEALTH, type IMachineCard, type IMachineChoice } from '@/next/features/sidebar/types';

const HEALTH_LABEL = {
  [MACHINE_HEALTH.ok]: t('next.machine.ok'),
  [MACHINE_HEALTH.warn]: t('next.machine.warn'),
  [MACHINE_HEALTH.bad]: t('next.machine.bad'),
  [MACHINE_HEALTH.off]: t('next.machine.off'),
} as const;

export interface IMachineCardProps {
  /** null while the machines load: the chip is there, its card says so. */
  machine: IMachineCard | null;
  others: readonly IMachineChoice[];
  /** A switch to another machine waits for the server. */
  switching: { id: string; pending: TPending } | null;
  onPick?: (id: string) => void;
  onManage?: () => void;
}

// A meter's bar length and its place in the cascade are geometry: the one thing the shell writes into `style`.
const meterStyle = (ratio: number, index: number) =>
  ({ '--v': Math.min(1, Math.max(0, ratio)), '--j': index }) as CSSProperties;

/**
 * The machine at the bottom of the sidebar: a server icon with a health dot. Hover (or focus) shows its card with the
 * load and what is wrong; a click keeps the card and opens the other machines under it.
 */
const MachineCard = ({ machine, others, switching, onPick, onManage }: IMachineCardProps) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const health = machine?.health ?? MACHINE_HEALTH.off;
  const label = machine
    ? t('next.machine.aria', { name: machine.name, health: HEALTH_LABEL[health] })
    : t('next.machine.loading');

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="hx-machine" data-health={health} data-open={open}>
      <button
        type="button"
        className="hx-machine__chip"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="server" size="sm" />
        <span className="hx-machine__dot" />
      </button>
      <div className="hx-machine__pop" role="dialog" aria-label={label}>
        <div className="hx-machine__head">
          <span className="hx-machine__title">{machine?.name ?? t('next.machine.loading')}</span>
          {others.length > 0 && <span className="hx-machine__more">{t('next.machine.clickForAll')}</span>}
        </div>
        {machine?.issue && (
          <div className="hx-machine__issue">
            <Icon name="triangle-alert" size="sm" />
            <span>
              <b>{machine.issue.title}</b> {machine.issue.text}
            </span>
          </div>
        )}
        {machine?.meters && (
          <div className="hx-machine__rows">
            {machine.meters.map((meter, index) => (
              <div
                key={meter.id}
                className="hx-machine__row"
                data-tone={meter.tone}
                style={meterStyle(meter.ratio, index)}
              >
                <Icon name={meter.icon} size="sm" />
                <span className="hx-machine__label">{meter.label}</span>
                <span className="hx-machine__bar">
                  <i />
                </span>
                <span className="hx-machine__val">{meter.value}</span>
              </div>
            ))}
          </div>
        )}
        {machine && machine.meters === null && health !== MACHINE_HEALTH.off && (
          <p className="hx-machine__wait">{t('next.machine.loadWaiting')}</p>
        )}
        {machine && machine.notes.length > 0 && (
          <div className="hx-machine__foot">
            {machine.notes.map((note) => (
              <span key={note}>{note}</span>
            ))}
          </div>
        )}
        <div className="hx-machine__others">
          <div className="hx-machine__others-in" inert={!open}>
            {others.length > 0 && <div className="hx-machine__others-label">{t('next.machine.others')}</div>}
            {others.map((other) => {
              const busy = switching?.id === other.id;
              return (
                <button
                  key={other.id}
                  type="button"
                  className="hx-machine__other"
                  data-health={other.health}
                  data-busy={busy}
                  data-slow={busy && switching?.pending === PENDING.slow}
                  aria-disabled={other.off || !onPick || busy}
                  onClick={() => {
                    if (!other.off && onPick && !busy) onPick(other.id);
                  }}
                >
                  <span className="hx-machine__odot" />
                  <span className="hx-machine__oname">{other.name}</span>
                  <span className="hx-machine__osub">{other.note}</span>
                  <Icon name="loader-circle" size="sm" className="hx-machine__ospin" />
                </button>
              );
            })}
            {onManage && (
              <button
                type="button"
                className="hx-machine__manage"
                onClick={() => {
                  setOpen(false);
                  onManage();
                }}
              >
                <Icon name="sliders-horizontal" size="sm" />
                {t('next.machine.manage')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MachineCard;
