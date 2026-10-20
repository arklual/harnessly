import { TwDialog, TwKbd } from '@/components/agents/ui';
import { useModKey } from '@/components/agents/sidebar/organizer-actions';

const SHORTCUTS = [
  { keys: ['K'], label: 'Поиск и команды' },
  { keys: ['⇧', 'O'], label: 'Новый диалог' },
  { keys: ['1…9'], label: 'Открыть закреплённый или диалог из открытого проекта' },
  { keys: ['B'], label: 'Показать или скрыть панель' },
  { keys: ['.'], label: 'Правая панель' },
  { keys: ['J'], label: 'Поиск по диалогу' },
] as const;

const ShortcutsDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const modKey = useModKey();
  return (
    <TwDialog open={open} onClose={onClose} title="Сочетания клавиш">
      <dl className="tw-shortcuts">
        {SHORTCUTS.map((shortcut) => (
          <div key={shortcut.label} className="tw-shortcuts-row">
            <dt>{shortcut.label}</dt>
            <dd>
              <TwKbd>
                {modKey}
                {shortcut.keys.join('')}
              </TwKbd>
            </dd>
          </div>
        ))}
      </dl>
    </TwDialog>
  );
};

export default ShortcutsDialog;
