// «Обзор» → «Как открывается по ссылке»: the device every page of the design opens in for whoever follows its link,
// unless a page names its own («Страницы» → a page's settings). One setting for the whole design, not per link.
import { Menu } from '@base-ui/react/menu';
import { useState } from 'react';
import { DEVICES } from '@/next/features/designly/devices';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import MenuPanel, { MenuRoot, useMenuActions } from '@/next/ui/menu-panel';

const deviceName = (id: string) => t(id ? `next.site.devices.${id}` : 'next.ds.pages.personalDevice');

export interface IDesignDevice {
  /** The device now ('' when every viewer keeps their own); null while it is read. */
  value: string | null;
  /** Null when the person may not change it. */
  onChange: ((device: string) => Promise<void>) | null;
}

export default function DesignDevice({ value, onChange }: IDesignDevice) {
  const menu = useMenuActions();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // A pick stands until the next read says what the design opens in.
  const [picked, setPicked] = useState<{ over: string | null; device: string } | null>(null);
  if (picked && picked.over !== value) setPicked(null);
  const shown = picked?.over === value ? picked.device : value;
  const label = t('next.ds.overview.openDevice');
  if (shown === null) return null;
  if (!onChange)
    return (
      <div className="hx-ds-row">
        <span className="hx-ds-row__label">{label}</span>
        <b className="hx-ds-row__value">{deviceName(shown)}</b>
      </div>
    );
  const change = async (device: string) => {
    if (busy || device === shown) return;
    setBusy(true);
    setPicked({ over: value, device });
    try {
      await onChange(device);
    } catch {
      setPicked(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="hx-ds-row">
      <span className="hx-ds-row__label">{label}</span>
      <MenuRoot
        actionsRef={menu}
        open={open}
        onOpenChange={(next) => {
          if (!next || !busy) setOpen(next);
        }}
      >
        <Menu.Trigger aria-disabled={busy} className="hx-ds-dd__btn" aria-label={label}>
          <span>{deviceName(shown)}</span>
          <Icon name="chevron-down" size="sm" />
        </Menu.Trigger>
        <MenuPanel actions={menu} label={label} className="hx-cmenu hx-page-menu hx-page-menu--devices">
          <Menu.RadioGroup value={shown} onValueChange={(id: string) => void change(id)}>
            {['', ...DEVICES.map((d) => d.id)].map((id) => (
              <Menu.RadioItem
                closeOnClick
                key={id}
                value={id}
                className="hx-cmenu__item"
                label={deviceName(id)}
              >
                <span>{deviceName(id)}</span>
                <Menu.RadioItemIndicator className="hx-page-menu__check">
                  <Icon name="check" size="sm" />
                </Menu.RadioItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </MenuPanel>
      </MenuRoot>
    </div>
  );
}
