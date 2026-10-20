import { ChevronDown, SquarePen } from 'lucide-react';
import { LAYER_ALIGN, TwKbd, TwMenuButton } from '@/components/agents/ui';
import { newConversationMenuItems } from '@/components/agents/sidebar/menus';
import { useModKey } from '@/components/agents/sidebar/organizer-actions';
import { useSidebarContext } from '@/components/agents/sidebar/sidebar-context';

/** «Новый диалог»: the welcome composer; [▾] starts Claude, Codex or a chat at once. */
const NewConversationAction = ({ onNew }: { onNew: () => void }) => {
  const context = useSidebarContext();
  const modKey = useModKey();
  return (
    <div className="tw-snew">
      <button type="button" className="tw-row tw-snew-main" onClick={onNew} title="Новый диалог · ⌘⇧O">
        <SquarePen aria-hidden="true" />
        <span className="tw-row-title">Новый диалог</span>
        <TwKbd className="tw-srow-kbd tw-snew-kbd">{modKey}⇧O</TwKbd>
      </button>
      <TwMenuButton
        items={newConversationMenuItems(context)}
        menuLabel="Сразу начать"
        align={LAYER_ALIGN.end}
        className="tw-icon-button tw-snew-more"
        aria-label="Сразу начать: Claude, Codex или чат"
        title="Сразу начать"
        disabled={context.busy}
      >
        <ChevronDown />
      </TwMenuButton>
    </div>
  );
};

export default NewConversationAction;
