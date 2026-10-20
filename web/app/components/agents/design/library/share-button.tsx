import { Check, Share2 } from 'lucide-react';
import { BUTTON_SIZE, BUTTON_VARIANT, TwButton, TwTooltip } from '@/components/agents/ui';
import useDesignLink from '@/hooks/use-design-link';
import type { IDesignLocation } from '@/lib/hl-conversation-url';

interface IShareButtonProps {
  location: IDesignLocation;
  /** The name the share sheet shows. */
  title: string;
  size?: (typeof BUTTON_SIZE)[keyof typeof BUTTON_SIZE];
}

/** «Поделиться»: the link of the place goes to the share sheet or the clipboard; the icon says it was copied. */
export const ShareButton = ({ location, title, size = BUTTON_SIZE.sm }: IShareButtonProps) => {
  const { share, shared } = useDesignLink();
  return (
    <TwTooltip content="Поделиться ссылкой">
      <TwButton
        size={size}
        variant={BUTTON_VARIANT.ghost}
        icon={shared ? <Check /> : <Share2 />}
        aria-label="Поделиться ссылкой"
        onClick={() => void share(location, title)}
      />
    </TwTooltip>
  );
};
