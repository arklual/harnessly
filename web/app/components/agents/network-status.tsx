import { Loader2, WifiLow } from 'lucide-react';
import { cn } from '@/lib/utils';
import { selectNetworkQuality, useNetworkHealthStore } from '@/lib/network-health';

const COPY = {
  machine: {
    label: 'Машина отвечает медленно',
    hint: 'Сеть в порядке: медленно отвечает машина, на которой работают агенты, — данные с неё обновляются с задержкой',
  },
  slow: {
    label: 'Медленная сеть',
    hint: 'Ответы сервера идут дольше обычного — данные обновляются с задержкой',
  },
  reconnecting: {
    label: 'Переподключаемся…',
    hint: 'Связь с сервером прервалась — восстанавливаем, данные догрузятся сами',
  },
} as const;

/** Says out loud why the page lags — a busy machine, a slow link or a dropped socket — instead of leaving stale data unexplained. */
const NetworkStatus = () => {
  const quality = useNetworkHealthStore(selectNetworkQuality);
  if (quality === 'ok') return null;
  return (
    <span className={cn('tw-net', `tw-net-${quality}`)} role="status" title={COPY[quality].hint}>
      {quality === 'reconnecting' ? <Loader2 className="tw-inline-spin" /> : <WifiLow />}
      <span className="tw-net-label">{COPY[quality].label}</span>
    </span>
  );
};

export default NetworkStatus;
