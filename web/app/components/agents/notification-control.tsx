import { appHost } from '@/lib/site';
import { useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Bell, BellOff, BellRing, Share, SquarePlus, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { BUTTON_SIZE, BUTTON_VARIANT, TwButton } from '@/components/agents/ui';
import { installApp, useInstallStore } from '@/hooks/use-install-prompt';
import { disablePush, enablePush, sendTestPush, usePushStore, type TPushState } from '@/hooks/use-web-push';

export const PUSH_STATE_LABEL: Record<TPushState, string> = {
  unknown: 'Уведомления',
  unsupported: 'Уведомления недоступны в этом браузере',
  'needs-install': 'Уведомления: добавь приложение на экран «Домой»',
  denied: 'Уведомления запрещены в браузере',
  off: 'Уведомления выключены — нажми, чтобы включить',
  on: 'Уведомления включены',
};

const isAppleDevice = () =>
  typeof navigator !== 'undefined' && /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);

const isTouchApple = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);

/** TCK-2857. Opened from the Home Screen or as an installed app window: nothing to install. */
const runsInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const subscribeDisplayMode = (onChange: () => void) => {
  const query = window.matchMedia('(display-mode: standalone)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

const useRunsInstalled = (): boolean =>
  useSyncExternalStore(subscribeDisplayMode, runsInstalled, () => false);

const InstallSteps = () => (
  <ol className="tw-notify-steps">
    <li>
      <Share />
      <span>Нажми «Поделиться» внизу Safari</span>
    </li>
    <li>
      <SquarePlus />
      <span>Выбери «На экран „Домой“»</span>
    </li>
    <li>
      <Smartphone />
      <span>Открой приложение с рабочего стола и включи уведомления здесь</span>
    </li>
  </ol>
);

export const PushStateIcon = ({ state }: { state: TPushState }) => {
  if (state === 'on') return <BellRing />;
  if (state === 'denied' || state === 'unsupported') return <BellOff />;
  return <Bell />;
};

interface IInstallSectionProps {
  installed: boolean;
  canInstall: boolean;
  iosStepsShown: boolean;
}

/**
 * TCK-2857. How to get the app on this device: the browser's own offer when it makes one, the Home Screen steps on an
 * iPhone, and otherwise the menu item every Chromium browser has, which installs any page.
 */
const InstallSection = ({ installed, canInstall, iosStepsShown }: IInstallSectionProps) => {
  if (installed)
    return (
      <p className="tw-notify-status" data-tone="ok">
        Открыто как приложение
      </p>
    );
  if (canInstall) {
    return (
      <>
        <p className="tw-notify-note">
          Приложение открывается отдельным окном без адресной строки; уведомления о готовых задачах приходят
          даже когда вкладка закрыта.
        </p>
        <div className="tw-notify-actions">
          <TwButton size={BUTTON_SIZE.sm} icon={<Smartphone />} onClick={() => void installApp()}>
            Установить приложение
          </TwButton>
        </div>
      </>
    );
  }
  if (isTouchApple()) return iosStepsShown ? null : <InstallSteps />;
  return (
    <p className="tw-notify-note">
      Установить как приложение: значок установки справа в адресной строке или меню ⋮ → «Трансляция,
      сохранение и отправка» → «Установить страницу как приложение» (Chrome, Edge, Яндекс Браузер).
    </p>
  );
};

/** Per-device switch: permission and subscription belong to this browser, not to the account. A view of the bell's popover. */
const PushSettings = ({ onBack }: { onBack: () => void }) => {
  const state = usePushStore((s) => s.state);
  const busy = usePushStore((s) => s.busy);
  const [testing, setTesting] = useState(false);
  const canInstall = useInstallStore((s) => s.offer !== null);
  const installed = useRunsInstalled();

  const test = async () => {
    setTesting(true);
    const ok = await sendTestPush().catch(() => false);
    setTesting(false);
    if (!ok) toast.error('Не получилось отправить проверочное уведомление');
  };

  const enable = async () => {
    const result = await enablePush();
    if (result.state === 'on') void test();
    else if (result.state === 'denied') toast.error(`Уведомления для ${appHost()} запрещены в настройках`);
    else if (result.error) toast.error(`Не получилось включить: ${result.error}`);
  };

  return (
    <div className="tw-notify-card">
      <div className="tw-notify-head">
        <button
          type="button"
          className="tw-icon-button tw-notify-back"
          aria-label="Назад к уведомлениям"
          title="Назад"
          onClick={onBack}
        >
          <ArrowLeft />
        </button>
        <span className="tw-notify-icon" data-state={state}>
          <PushStateIcon state={state} />
        </span>
        <div>
          <strong>Push на этом устройстве</strong>
          <small>Когда агент закончил работу или ждёт твоего ответа</small>
        </div>
      </div>

      {state === 'on' && (
        <>
          <p className="tw-notify-status" data-tone="ok">
            Включены на этом устройстве
          </p>
          <p className="tw-notify-note">
            Пока ты смотришь в приложение, они приходят карточкой здесь, а телефон молчит.
          </p>
          <div className="tw-notify-actions">
            <TwButton size={BUTTON_SIZE.sm} variant={BUTTON_VARIANT.primary} pending={testing} onClick={test}>
              Прислать проверочное
            </TwButton>
            <TwButton size={BUTTON_SIZE.sm} pending={busy} onClick={() => void disablePush()}>
              Выключить
            </TwButton>
          </div>
        </>
      )}

      {state === 'off' && (
        <>
          <p className="tw-notify-status">Выключены на этом устройстве</p>
          <div className="tw-notify-actions">
            <TwButton size={BUTTON_SIZE.sm} variant={BUTTON_VARIANT.primary} pending={busy} onClick={enable}>
              Включить
            </TwButton>
          </div>
        </>
      )}

      <InstallSection
        installed={installed}
        canInstall={canInstall}
        iosStepsShown={state === 'needs-install'}
      />

      {state === 'needs-install' && (
        <>
          <p className="tw-notify-status">
            На iPhone уведомления приходят только в приложение с экрана «Домой»
          </p>
          <InstallSteps />
        </>
      )}

      {state === 'denied' && (
        <>
          <p className="tw-notify-status" data-tone="warn">
            Запрещены в настройках
          </p>
          <p className="tw-notify-note">
            {isAppleDevice()
              ? 'Открой Настройки → Уведомления → это приложение и разреши их, потом вернись сюда.'
              : `Разреши уведомления для ${appHost()} в настройках сайта (значок слева от адреса) и обнови страницу.`}
          </p>
        </>
      )}

      {(state === 'unsupported' || state === 'unknown') && (
        <p className="tw-notify-note">
          Этот браузер не поддерживает web push. Подойдут Chrome, Edge, Firefox, Safari на Mac и приложение с
          экрана «Домой» на iPhone.
        </p>
      )}
    </div>
  );
};

export default PushSettings;
