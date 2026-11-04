// The switch between looking at a project and editing it, in the bars of a deck and a video (the site's bar draws its
// own with the same ISiteMode): «Редактировать» / «Запросить доступ» while looking, «Просмотр» while editing.
import type { ISiteMode } from '@/next/features/designly/site-view';
import Icon from '@/next/ui/icon';

const ModeButton = ({ mode }: { mode: ISiteMode }) => (
  <button
    type="button"
    className="hx-btn"
    data-variant={mode.primary ? 'primary' : 'ghost'}
    data-size="sm"
    data-k="mode"
    onClick={mode.onClick}
  >
    <Icon name={mode.icon} />
    <span>{mode.label}</span>
  </button>
);

export default ModeButton;
