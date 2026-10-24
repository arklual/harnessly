// The right pane's contents as the design draws them (.hx-pane > .hx-browser): the strip of tabs with «+» for the
// tools, «во всю ширину» and close; the bar with the tab's title and what it is about; the tab's body. On the phone the
// strip begins with «Чат», which takes the person back.
import { useState, type ReactNode } from 'react';
import Icon from '@/next/ui/icon';
import { t } from '@/next/i18n';
import '@/next/styles/pane.css';

const TAB_OUT_MS = 200;

export interface IPaneTab {
  id: string;
  icon: string;
  name: string;
  /** Stays open: no close button. */
  pinned?: boolean;
  /** Opened behind the tab on screen and not looked at yet: a dot until it is. */
  unread?: boolean;
  /** Holds text that is not saved: a dot by its name. */
  dirty?: boolean;
}

export interface IToolPaneProps {
  tabs: IPaneTab[];
  tab: string;
  /** The open tab is the launcher: it has no bar. */
  launcher: boolean;
  /** The open tab draws its own address bar (a browser tab): the pane's bar would repeat it. */
  ownBar?: boolean;
  title: string;
  sub: string;
  maxed: boolean;
  onPick: (id: string) => void;
  onCloseTab: (id: string) => void;
  onAdd: () => void;
  onToggleMax: () => void;
  onClose: () => void;
  /** The open tab's own buttons at the end of its bar. */
  actions?: ReactNode;
  children: ReactNode;
}

const ToolPane = ({
  tabs,
  tab,
  launcher,
  ownBar = false,
  title,
  sub,
  maxed,
  onPick,
  onCloseTab,
  onAdd,
  onToggleMax,
  onClose,
  actions,
  children,
}: IToolPaneProps) => {
  const [closing, setClosing] = useState<string | null>(null);
  // The bar reads as an address: the tab's name, and its link once clicked (another tab shows its name again).
  const [linkOf, setLinkOf] = useState<string | null>(null);
  const showLink = linkOf === tab && sub !== '' && sub !== title;
  const closeTab = (id: string) => {
    setClosing(id);
    window.setTimeout(() => {
      setClosing(null);
      onCloseTab(id);
    }, TAB_OUT_MS);
  };
  const maxLabel = maxed ? t('next.pane.unmax') : t('next.pane.max');

  return (
    <div className="hx-browser">
      <div className="hx-strip">
        <button type="button" className="hx-tochat" aria-label={t('next.pane.toChat')} onClick={onClose}>
          <Icon name="message-square" size="sm" />
          <span>{t('next.pane.chat')}</span>
        </button>
        <div className="hx-strip__tabs" role="tablist" aria-label={t('next.pane.tabs')}>
          {tabs.map((x) => (
            <div
              key={x.id}
              className="hx-tab"
              role="tab"
              tabIndex={0}
              aria-selected={x.id === tab}
              data-state={closing === x.id ? 'closing' : 'open'}
              data-unread={x.unread || undefined}
              data-dirty={x.dirty || undefined}
              title={x.name}
              onClick={(event) => {
                if ((event.target as Element).closest('.hx-tab__x')) return;
                onPick(x.id);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.target === event.currentTarget) onPick(x.id);
              }}
            >
              <Icon name={x.icon} size="sm" className="hx-tab__ic" />
              <span className="hx-tab__name">{x.name}</span>
              {!x.pinned && (
                <button
                  type="button"
                  className="hx-tab__x"
                  aria-label={t('next.pane.closeTab')}
                  onClick={(event) => {
                    event.stopPropagation();
                    closeTab(x.id);
                  }}
                >
                  <Icon name="x" size="sm" />
                </button>
              )}
            </div>
          ))}
        </div>
        <button
          type="button"
          className="hx-head-btn hx-tipped hx-tabs__add"
          aria-label={t('next.pane.tools')}
          onClick={onAdd}
        >
          <Icon name="plus" />
          <span className="hx-tip" data-pos="below">
            {t('next.pane.tools')}
          </span>
        </button>
        <button
          type="button"
          className="hx-head-btn hx-tipped hx-strip__max"
          aria-label={maxLabel}
          onClick={onToggleMax}
        >
          <Icon name={maxed ? 'minimize-2' : 'maximize-2'} />
          <span className="hx-tip" data-pos="below" data-align="end">
            {maxLabel}
          </span>
        </button>
        <button
          type="button"
          className="hx-head-btn hx-tipped hx-pane__x"
          aria-label={t('next.pane.close')}
          onClick={onClose}
        >
          <Icon name="x" />
          <span className="hx-tip" data-pos="below" data-align="end">
            {t('next.pane.closeShort')}
            <kbd>Esc</kbd>
          </span>
        </button>
      </div>
      {!launcher && !ownBar && (
        <div className="hx-browser__bar hx-pane__bar">
          <button
            type="button"
            className="hx-pane__addr"
            data-link={showLink || undefined}
            title={sub || title}
            aria-label={showLink ? title : t('next.pane.showLink', { name: title })}
            onClick={() => setLinkOf(showLink ? null : tab)}
          >
            {showLink ? sub : title}
          </button>
          {actions}
        </div>
      )}
      <div className="hx-pane__body">{children}</div>
    </div>
  );
};

export default ToolPane;
