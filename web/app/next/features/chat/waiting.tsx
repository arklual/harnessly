// The line under a finished answer while the agent waits for its background agents («✻ Ждёт 4 фоновых агентов»): the
// same star as the live turn's, calm, and a tap brings up the right column with the agents it waits for.
import { plural, t } from '@/next/i18n';
import '@/next/styles/background.css';

export interface IWaitingLineProps {
  /** Background agents still running. */
  count: number;
  onOpen: () => void;
}

const WaitingLine = ({ count, onOpen }: IWaitingLineProps) => (
  <button type="button" className="hx-now hx-wait hx-tipped" role="status" onClick={onOpen}>
    <span className="hx-now__status">
      <span className="hx-now__star">✻</span>
      <span className="hx-now__word">{plural(count, 'next.bg.waiting')}</span>
    </span>
    <span className="hx-tip">{t('next.bg.waitingTip')}</span>
  </button>
);

export default WaitingLine;
