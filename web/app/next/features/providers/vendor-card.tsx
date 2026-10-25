// A vendor of the «Модели» page: its name, one line of what is connected, and on opening the presets with the key form.
// The card follows the «Модели и ключи» cards (.hx-acct) so the two pages read as one family.
import { useState } from 'react';
import {
  defaultPreset,
  presetsOfVendor,
  type IPresetActions,
  type IPresetState,
  type PresetId,
  type Vendor,
} from '@/next/features/providers/model';
import PresetPanel from '@/next/features/providers/preset-panel';
import { t } from '@/next/i18n';
import '@/next/styles/providers.css';
import Icon from '@/next/ui/icon';
import Segmented from '@/next/ui/segmented';

/** What the card says under the vendor's name. */
export const vendorStatus = (vendor: Vendor, states: readonly IPresetState[]): string => {
  const have = presetsOfVendor(vendor, states).filter((s) => s.configured);
  if (have.length === 0) return t('next.providers.off');
  const first = have[0];
  if (presetsOfVendor(vendor, states).length === 1) return t('next.providers.on', { tail: first.tail ?? '' });
  return t('next.providers.onPreset', {
    preset: t(`next.providers.preset.${first.id}`),
    tail: first.tail ?? '',
  });
};

interface IVendorCardProps extends IPresetActions {
  vendor: Vendor;
  states: readonly IPresetState[];
  open: boolean;
  onToggle: (vendor: Vendor) => void;
}

const VendorCard = ({ vendor, states, open, onToggle, ...actions }: IVendorCardProps) => {
  const presets = presetsOfVendor(vendor, states);
  const [picked, setPicked] = useState<PresetId>(() => defaultPreset(vendor, states));
  const current = presets.find((p) => p.id === picked) ?? presets[0];
  const name = t(`next.providers.vendor.${vendor}`);
  return (
    <div className="hx-acct hx-prov" data-open={open}>
      <button type="button" className="hx-acct__head" aria-expanded={open} onClick={() => onToggle(vendor)}>
        <span className="hx-acct__logo">
          <i className="hx-agent" data-agent={vendor} aria-hidden="true" />
        </span>
        <span className="hx-acct__text">
          <span className="hx-acct__name hx-prov__name">{name}</span>
          <span className="hx-acct__status">{vendorStatus(vendor, states)}</span>
        </span>
        <Icon name="chevron-down" size="sm" className="hx-acct__chev" />
      </button>
      <div className="hx-acct__body">
        <div className="hx-acct__inner" inert={!open || undefined}>
          <div className="hx-prov__body">
            {presets.length > 1 && (
              <Segmented
                label={t('next.providers.presetAria')}
                value={current.id}
                options={presets.map((p) => ({ value: p.id, label: t(`next.providers.preset.${p.id}`) }))}
                onChange={setPicked}
              />
            )}
            <PresetPanel key={current.id} state={current} vendor={name} {...actions} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default VendorCard;
