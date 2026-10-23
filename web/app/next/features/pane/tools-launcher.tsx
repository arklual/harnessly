// «Инструменты» (.hx-tl): what the pane can open, in groups, with a search that also takes an address — Enter opens
// the first tool found, or the address in the browser.
import { useState } from 'react';
import Icon from '@/next/ui/icon';
import { parseAddress, type IAddress } from '@/next/features/pane/address';
import { t } from '@/next/i18n';

export interface ITool {
  id: string;
  group: string;
  icon: string;
  name: string;
  hint: string;
  kbd?: string;
}

export interface IToolGroup {
  id: string;
  label: string;
}

export interface IToolsLauncherProps {
  tools: ITool[];
  groups: IToolGroup[];
  onOpen: (id: string) => void;
  onAddress: (address: IAddress) => void;
}

const ToolsLauncher = ({ tools, groups, onOpen, onAddress }: IToolsLauncherProps) => {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const found = tools.filter((x) => !q || `${x.name} ${x.hint}`.toLowerCase().includes(q));
  const address = parseAddress(query);
  const shown = groups
    .map((g) => ({ ...g, items: found.filter((x) => x.group === g.id) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="hx-tl">
      <label className="hx-tl__search">
        <Icon name="search" size="sm" />
        <input
          type="text"
          autoComplete="off"
          autoFocus
          placeholder={t('next.pane.toolsSearch')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (address) onAddress(address);
            else if (found[0]) onOpen(found[0].id);
          }}
        />
      </label>
      {address && (
        <button type="button" className="hx-tl__url" onClick={() => onAddress(address)}>
          <span className="hx-tl__ico">
            <Icon name="globe" />
          </span>
          <span className="hx-tl__name">
            {t('next.pane.openAddress')} <b>{address.text}</b>
          </span>
          <kbd className="hx-tl__kbd">↵</kbd>
        </button>
      )}
      {shown.map((g) => (
        <div key={g.id}>
          <div className="hx-tl__label">{g.label}</div>
          <div className="hx-tl__grid">
            {g.items.map((x, i) => (
              <button
                key={x.id}
                type="button"
                className="hx-tl__tile"
                data-i={i}
                aria-selected={!!q && found[0] === x}
                title={x.hint}
                onClick={() => onOpen(x.id)}
              >
                <span className="hx-tl__ico">
                  <Icon name={x.icon} />
                </span>
                <span className="hx-tl__name">{x.name}</span>
                {x.kbd && <kbd className="hx-tl__kbd">{x.kbd}</kbd>}
              </button>
            ))}
          </div>
        </div>
      ))}
      {found.length === 0 && !address && <div className="hx-tv__empty">{t('next.pane.noTool')}</div>}
    </div>
  );
};

export default ToolsLauncher;
