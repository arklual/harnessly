// «+» of the field: a photo or screenshot (up to 10 MB), a file (up to 50 MB), the earlier and quick prompts, and
// context to mention (project, task, design). On a computer it is a small menu over the button; on a phone a sheet from the bottom with large tiles.
import { useCallback, useState, type ChangeEvent } from 'react';
import type { ComposerContext } from '@/next/features/composer/types';
import Icon from '@/next/ui/icon';
import Popover from '@/next/ui/popover';
import Sheet from '@/next/ui/sheet';
import { usePhone } from '@/next/ui/use-media';
import { t } from '@/next/i18n';

export type TAttachKind = 'photo' | 'file' | 'camera';

// What each kind asks the system picker for. A photo asks for image/* and not for image/heic by name: the iPhone hands a
// JPEG over for the first and the HEIC original for the second, and the agents read no HEIC. The camera takes one shot.
const PICKER: Record<TAttachKind, { accept?: string; multiple: boolean; capture?: 'environment' }> = {
  photo: { accept: 'image/*', multiple: true },
  camera: { accept: 'image/*', multiple: false, capture: 'environment' },
  file: { multiple: true },
};
const KINDS = Object.keys(PICKER) as TAttachKind[];

interface IPlusMenuProps {
  contexts: ComposerContext[];
  /** The files the person picked; the pickers are in this component, so they stay in the page while the menu closes. */
  onFiles: (files: File[]) => void;
  onContext: (id: string) => void;
  /** Opens the list of earlier and quick prompts over the field. */
  onPrompts: () => void;
  disabled?: boolean;
}

const PlusMenu = ({ contexts, onFiles, onContext, onPrompts, disabled = false }: IPlusMenuProps) => {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const [pickers, setPickers] = useState<Partial<Record<TAttachKind, HTMLInputElement | null>>>({});
  const bindPhoto = useCallback(
    (node: HTMLInputElement | null) => setPickers((all) => ({ ...all, photo: node })),
    [],
  );
  const bindCamera = useCallback(
    (node: HTMLInputElement | null) => setPickers((all) => ({ ...all, camera: node })),
    [],
  );
  const bindFile = useCallback(
    (node: HTMLInputElement | null) => setPickers((all) => ({ ...all, file: node })),
    [],
  );
  const binders = { photo: bindPhoto, camera: bindCamera, file: bindFile };
  const pick = (what: () => void) => () => {
    setOpen(false);
    what();
  };
  // The picker opens inside the tap itself: iOS opens it for nothing else, and an input that is not in the page may
  // never report the choice there.
  const attach = (kind: TAttachKind) => {
    pickers[kind]?.click();
  };
  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const files = [...(input.files ?? [])];
    // The same file may be picked again; the files themselves stay valid.
    input.value = '';
    if (files.length > 0) onFiles(files);
  };
  const inputs = KINDS.map((kind) => (
    <input
      key={kind}
      ref={binders[kind]}
      type="file"
      className="hx-plus__input"
      data-kind={kind}
      accept={PICKER[kind].accept}
      multiple={PICKER[kind].multiple}
      capture={PICKER[kind].capture}
      tabIndex={-1}
      aria-hidden="true"
      onChange={picked}
    />
  ));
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
        {inputs}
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
              onClick={pick(() => attach('photo'))}
            >
              <Icon name="image" />
              {t('next.plus.photosFiles')}
            </button>
            <button
              type="button"
              className="hx-plus__tile"
              role="menuitem"
              onClick={pick(() => attach('camera'))}
            >
              <Icon name="camera" />
              {t('next.plus.camera')}
            </button>
            <button
              type="button"
              className="hx-plus__tile"
              role="menuitem"
              onClick={pick(() => attach('file'))}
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
    <>
      {inputs}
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
            onClick={pick(() => attach('photo'))}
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
            onClick={pick(() => attach('file'))}
          >
            <Icon name="paperclip" size="sm" />
            <span className="hx-plus__name">{t('next.plus.file')}</span>
            <span className="hx-plus__hint">{t('next.plus.fileLimit')}</span>
          </button>
          {contextItems.length > 0 && <div className="hx-plus__sep" />}
          {contextItems}
        </div>
      </Popover>
    </>
  );
};

export default PlusMenu;
