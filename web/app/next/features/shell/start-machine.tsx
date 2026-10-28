// TCK-3194. The machine the new chat starts on, under the greeting: the default one (picked in the sidebar) unless the
// person picks another here, for this chat only. A machine that cannot take a chat now is shown dimmed with the word why.
import { Menu } from '@base-ui/react/menu';
import Icon from '@/next/ui/icon';
import MenuPanel, { useMenuActions } from '@/next/ui/menu-panel';
import type { IMachineChoice } from '@/next/features/sidebar/types';
import { t } from '@/next/i18n';

export interface IStartMachineProps {
  /** Every machine of the person, the default first. */
  choices: readonly IMachineChoice[];
  /** The one the chat starts on now. */
  current: string;
  onPick: (id: string) => void;
}

const StartMachine = ({ choices, current, onPick }: IStartMachineProps) => {
  const actions = useMenuActions();
  const on = choices.find((c) => c.id === current);
  if (!on || choices.length < 2) return null;
  return (
    <Menu.Root actionsRef={actions}>
      <Menu.Trigger
        render={
          <button type="button" className="hx-hello__on" aria-label={t('next.newChat.onMachinePick')}>
            <Icon name="server" size="sm" />
            <span className="hx-hello__on-name">{t('next.newChat.onMachine', { machine: on.name })}</span>
            <Icon name="chevron-down" size="sm" className="hx-hello__on-chev" />
          </button>
        }
      />
      <MenuPanel
        actions={actions}
        className="hx-cmenu"
        label={t('next.newChat.onMachinePick')}
        sideOffset={6}
      >
        {choices.map((c) => (
          <Menu.Item
            key={c.id}
            className="hx-cmenu__item"
            role="menuitemradio"
            aria-checked={c.id === current}
            disabled={c.off}
            onClick={() => onPick(c.id)}
          >
            <Icon name="server" size="sm" />
            <span className="hx-cmenu__txt">{c.name}</span>
            {c.note && <span className="hx-hello__on-note">{c.note}</span>}
            <Icon name="check" size="sm" className="hx-cmenu__check" />
          </Menu.Item>
        ))}
      </MenuPanel>
    </Menu.Root>
  );
};

export default StartMachine;
