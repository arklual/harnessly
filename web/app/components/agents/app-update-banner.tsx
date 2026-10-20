import { RefreshCw, X } from 'lucide-react';
import useAppUpdate from '@/hooks/use-app-update';

/** «Вышла новая версия · Обновить» over the conversation once the server serves a newer build (TCK-2899). */
const AppUpdateBanner = () => {
  const update = useAppUpdate();
  if (!update.available) return null;
  return (
    <div className="tw-update-banner" role="status">
      <RefreshCw aria-hidden="true" />
      <span>Вышла новая версия</span>
      <button type="button" className="tw-update-banner-go" onClick={update.reload}>
        Обновить
      </button>
      <button
        type="button"
        className="tw-update-banner-close"
        aria-label="Позже"
        title="Позже"
        onClick={update.dismiss}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
};

export default AppUpdateBanner;
