import { useCallback } from 'react';
import { BUTTON_VARIANT, DIALOG_SIZE, TwButton, TwDialog } from '@/components/agents/ui';
import useConfigStore from '@/hooks/use-config-store';
import useVoiceKeyCapture from '@/hooks/use-voice-key-capture';
import { isMac } from '@/lib/keyboard-shortcuts';
import { voiceKeyLabel } from '@/lib/voice-key';

/** The dictation key as the menus show it. */
export const useVoiceKeyLabel = (): string | null => {
  const key = useConfigStore((s) => s.voiceSettings.key);
  return key ? voiceKeyLabel(key, isMac) : null;
};

interface IVoiceKeyDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * TCK-2676. «Клавиша диктовки»: press «Назначить», press the key. A tap of that key then starts dictation in the
 * composer and the next tap ends it, without holding.
 */
const VoiceKeyDialog = ({ open, onClose }: IVoiceKeyDialogProps) => {
  const label = useVoiceKeyLabel();
  const setVoiceSettings = useConfigStore((s) => s.setVoiceSettings);
  const assign = useCallback((key: string) => setVoiceSettings({ key }), [setVoiceSettings]);
  const { capturing, refused, start, cancel } = useVoiceKeyCapture(assign);
  const close = () => {
    cancel();
    onClose();
  };

  return (
    <TwDialog
      open={open}
      onClose={close}
      title="Клавиша диктовки"
      description="Одно нажатие включает диктовку в поле ввода, следующее завершает. Удерживать не нужно."
      size={DIALOG_SIZE.sm}
      // While a key is awaited Escape belongs to the capture, not to the dialog.
      dismissible={!capturing}
      footer={<TwButton onClick={close}>Готово</TwButton>}
    >
      <div className="tw-voice-key">
        <output className="tw-voice-key-value" data-capturing={capturing || undefined} aria-live="polite">
          {capturing ? 'Нажмите клавишу…' : (label ?? 'Не задана')}
        </output>
        <div className="tw-voice-key-actions">
          <TwButton
            variant={capturing ? BUTTON_VARIANT.ghost : BUTTON_VARIANT.primary}
            onClick={capturing ? cancel : start}
          >
            {capturing ? 'Отмена' : label ? 'Изменить' : 'Назначить'}
          </TwButton>
          {label && !capturing && (
            <TwButton variant={BUTTON_VARIANT.ghost} onClick={() => setVoiceSettings({ key: null })}>
              Сбросить
            </TwButton>
          )}
        </div>
        <p className="tw-voice-key-note" role={refused ? 'alert' : undefined}>
          {refused
            ? 'Эта клавиша печатает или правит текст. Подойдёт модификатор (Option, Ctrl, Shift, ⌘) или F-клавиша.'
            : 'Подойдёт одиночная клавиша: правый Option, правый Ctrl, F-клавиша. Вместе с другой клавишей (Option+буква) она диктовку не включает.'}
        </p>
      </div>
    </TwDialog>
  );
};

export default VoiceKeyDialog;
