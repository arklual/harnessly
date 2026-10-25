// One of a few choices from a small menu (a role, a level, a term): a button with the current one and a panel that
// opens under it and leaves with its animation. No native select.
import { useState } from 'react';
import Icon from '@/next/ui/icon';
import Popover from '@/next/ui/popover';

export interface IChoice<V extends string> {
  value: V;
  label: string;
}

interface IChoiceMenuProps<V extends string> {
  label: string;
  value: V;
  options: readonly IChoice<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
}

const ChoiceMenu = <V extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: IChoiceMenuProps<V>) => {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={label}
      side="bottom"
      align="start"
      className="hx-acc-pop"
      trigger={
        <button type="button" className="hx-acc-pick" aria-label={label} disabled={disabled}>
          <span>{current?.label ?? ''}</span>
          <Icon name="chevron-down" size="sm" />
        </button>
      }
    >
      <div role="menu" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="menuitemradio"
            aria-checked={option.value === value}
            className="hx-option"
            onClick={() => {
              setOpen(false);
              if (option.value !== value) onChange(option.value);
            }}
          >
            <span className="hx-option__text">
              <span className="hx-option__name">{option.label}</span>
            </span>
            <Icon name="check" size="sm" className="hx-option__check" />
          </button>
        ))}
      </div>
    </Popover>
  );
};

export default ChoiceMenu;
