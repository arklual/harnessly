// «+» of the field: a photo or screenshot (up to 10 MB), a file (up to 50 MB), the earlier and quick prompts, and
// context to mention (project, task, design). On a computer it is a small menu over the button; on a phone a sheet from the bottom with large tiles.
import { useState } from 'react';
import type { ComposerContext } from '@/next/features/composer/types';
import Icon from '@/next/ui/icon';
import Popover from '@/next/ui/popover';
import Sheet from '@/next/ui/sheet';
import { usePhone } from '@/next/ui/use-media';
import { t } from '@/next/i18n';

export type TAttachKind = 'photo' | 'file' | 'camera';

interface IPlusMenuProps {
  contexts: ComposerContext[];
  onAttach: (kind: TAttachKind) => void;
  onContext: (id: string) => void;
  /** Opens the list of earlier and quick prompts over the field. */
  onPrompts: () => void;
  disabled?: boolean;
}

const PlusMenu = ({ contexts, onAttach, onContext, onPrompts, disabled = false }: IPlusMenuProps) => {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const pick = (what: () => void) => () => {
    setOpen(false);
    what();
  };
  const trigger = (
    <button
      type="button"
      className="hx-round hx-plus-btn"
      data-variant="ghost"
      data-size="sm"
      aria-label={t('next.plus.label')}
      aria-expanded={open}
      disabled={disabled}
      onClick={phone ? () => setOpen(true) : undefined}
    >
      <Icon name="plus" className="hx-plus-btn__ic" />
    </button>
  );
  const contextItems = contexts.map((item) => (
    <button
      key={item.id}
      type="button"
      className="hx-plus__item"
      role="menuitem"
      onClick={pick(() => onContext(item.id))}
    >
      <Icon name={item.icon} size="sm" />
      <span className="hx-plus__name">{item.label}</span>
      <Icon name="chevron-right" size="sm" className="hx-plus__chev" />
    </button>
  ));

  if (phone) {
    return (
      <>
        {trigger}
        <Sheet
          open={open}
          onClose={() => setOpen(false)}
          label={t('next.plus.label')}
          className="hx-plus-sheet"
        >
          <div className="hx-plus__tiles" role="menu">
            <button
              type="button"
              className="hx-plus__tile"
              role="menuitem"
              onClick={pick(() => onAttach('photo'))}
            >
              <Icon name="image" />
              {t('next.plus.photosFiles')}
            </button>
            <button
              type="button"
              className="hx-plus__tile"
              role="menuitem"
              onClick={pick(() => onAttach('camera'))}
            >
              <Icon name="camera" />
              {t('next.plus.camera')}
            </button>
            <button
              type="button"
              className="hx-plus__tile"
              role="menuitem"
              onClick={pick(() => onAttach('file'))}
            >
              <Icon name="paperclip" />
              {t('next.plus.file')}
            </button>
          </div>
          <button type="button" className="hx-plus__item" role="menuitem" onClick={pick(onPrompts)}>
            <Icon name="history" size="sm" />
            <span className="hx-plus__name">{t('next.plus.prompts')}</span>
          </button>
          {contextItems.length > 0 && <div className="hx-plus__sep" />}
          {contextItems}
        </Sheet>
      </>
    );
  }

  return (
    <Popover
      trigger={trigger}
      hint={t('next.plus.tip')}
      open={open}
      onOpenChange={setOpen}
      label={t('next.plus.label')}
      className="hx-plus"
    >
      <div className="hx-plus__pane" role="menu">
        <button
          type="button"
          className="hx-plus__item"
          role="menuitem"
          onClick={pick(() => onAttach('photo'))}
        >
          <Icon name="image" size="sm" />
          <span className="hx-plus__name">{t('next.plus.photo')}</span>
          <span className="hx-plus__hint">{t('next.plus.photoLimit')}</span>
        </button>
        <button type="button" className="hx-plus__item" role="menuitem" onClick={pick(onPrompts)}>
          <Icon name="history" size="sm" />
          <span className="hx-plus__name">{t('next.plus.prompts')}</span>
          <span className="hx-plus__hint">{t('next.plus.promptsHint')}</span>
        </button>
        <button
          type="button"
          className="hx-plus__item"
          role="menuitem"
          onClick={pick(() => onAttach('file'))}
        >
          <Icon name="paperclip" size="sm" />
          <span className="hx-plus__name">{t('next.plus.file')}</span>
          <span className="hx-plus__hint">{t('next.plus.fileLimit')}</span>
        </button>
        {contextItems.length > 0 && <div className="hx-plus__sep" />}
        {contextItems}
      </div>
    </Popover>
  );
};

export default PlusMenu;
