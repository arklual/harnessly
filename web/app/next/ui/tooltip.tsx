// A hint over a control on Base UI's Tooltip (headless): it waits 450 ms like the design's .hx-tip, never shows on
// touch (no hover there), mounts inside .hx-root and leaves with an animation ([data-ending-style]).
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import type { ReactElement } from 'react';
import { usePortalContainer } from '@/next/ui/portal';

const DELAY_MS = 450;

interface ITooltipProps {
  label: string;
  keys?: string[];
  side?: 'top' | 'bottom';
  children: ReactElement;
}

const Tooltip = ({ label, keys, side = 'top', children }: ITooltipProps) => {
  const container = usePortalContainer();
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger delay={DELAY_MS} render={children} />
      <BaseTooltip.Portal container={container}>
        <BaseTooltip.Positioner className="hx-tip-pos" side={side} sideOffset={10} collisionPadding={8}>
          <BaseTooltip.Popup className="hx-tip">
            {label}
            {keys?.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
};

export default Tooltip;
