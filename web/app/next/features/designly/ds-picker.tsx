// The design system of a new project (the design's .hx-dl-ds): a chip in the field's bar, a panel with a search over
// the systems the machine has and «Без дизайн-системы» at its foot. Making a design system itself needs none: the
// chip goes away then.
import { useEffect, useRef, useState } from 'react';
import Icon from '@/next/ui/icon';
import { usePresentFlag } from '@/next/ui/presence';
import type { IDesignSystem } from '@/next/features/designly/api';
import { t } from '@/next/i18n';

const POP_EXIT_MS = 200;

export interface IDsPickerProps {
  systems: readonly IDesignSystem[];
  /** null: no design system. */
  value: string | null;
  shown: boolean;
  onChange: (id: string | null) => void;
}

const DsPicker = ({ systems, value, shown, onChange }: IDsPickerProps) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const pop = usePresentFlag(open && shown, POP_EXIT_MS);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = systems.find((s) => s.id === value) ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const found = systems.filter((s) => !q || `${s.label} ${s.desc}`.toLowerCase().includes(q));
  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <div className="hx-dl-ds" data-on={shown} ref={rootRef}>
      <button
        type="button"
        className="hx-dl-ds__btn"
        aria-expanded={open && shown}
        tabIndex={shown ? 0 : -1}
        onClick={() => {
          setQuery('');
          setOpen((now) => !now);
        }}
      >
        <span className="hx-dl-dot" data-ds={current ? current.id : 'none'} />
        <span className="hx-dl-ds__name">{current ? current.label : t('next.designly.noDs')}</span>
        <span className="hx-dl-ds__short">{current ? current.label : t('next.designly.dsShort')}</span>
        <i className="hx-icon" data-size="sm" data-i="chevron-down" data-chev="" aria-hidden="true" />
      </button>
      {pop.mounted && (
        <div className="hx-dl-pop" data-state={pop.state} role="dialog" aria-label={t('next.designly.ds')}>
          <label className="hx-dl-pop__search">
            <Icon name="search" size="sm" />
            <input
              type="search"
              autoFocus
              autoComplete="off"
              placeholder={t('next.designly.dsSearch')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && found[0]) pick(found[0].id);
              }}
            />
          </label>
          <div className="hx-dl-pop__list">
            {found.length > 0 && <div className="hx-dl-pop__label">{t('next.designly.dsGroup')}</div>}
            {found.map((s) => (
              <button
                key={s.id}
                type="button"
                className="hx-option"
                aria-selected={s.id === value}
                onClick={() => pick(s.id)}
              >
                <span className="hx-dl-dot" data-ds={s.id} />
                <span className="hx-option__text">
                  <span className="hx-option__name">{s.label}</span>
                  {s.desc && <span className="hx-option__desc">{s.desc}</span>}
                </span>
                <Icon name="check" size="sm" className="hx-option__check" />
              </button>
            ))}
            {found.length === 0 && <div className="hx-dl-pop__none">{t('next.designly.dsNone')}</div>}
          </div>
          <div className="hx-dl-pop__foot">
            <button
              type="button"
              className="hx-option"
              aria-selected={value === null}
              onClick={() => pick(null)}
            >
              <span className="hx-dl-dot" data-ds="none" />
              <span className="hx-option__text">
                <span className="hx-option__name">{t('next.designly.noDs')}</span>
                <span className="hx-option__desc">{t('next.designly.noDsDesc')}</span>
              </span>
              <Icon name="check" size="sm" className="hx-option__check" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DsPicker;
