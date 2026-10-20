import { useEffect, useId, useRef } from 'react';
import { ChevronRight, MoreHorizontal, Plus } from 'lucide-react';
import { LAYER_ALIGN, TwMenuButton, TwSpinner, cx, useTwContextMenu } from '@/components/agents/ui';
import ConversationRow, { STATUS_LABEL } from '@/components/agents/sidebar/conversation-row';
import ProjectTile from '@/components/agents/sidebar/project-tile';
import { newConversationMenuItems, projectMenuItems } from '@/components/agents/sidebar/menus';
import { useSidebarContext } from '@/components/agents/sidebar/sidebar-context';
import useSidebarView from '@/hooks/use-sidebar-view';
import { PROJECT_PAGE, type IProjectModel } from '@/lib/hl-sidebar-model';

/** One project: a folder that opens in place, its newest five conversations and «Показать ещё». */
const ProjectFolder = ({ model }: { model: IProjectModel }) => {
  const context = useSidebarContext();
  const { project, rows, shown, collapsed, summary } = model;
  const toggleProject = useSidebarView((s) => s.toggleProject);
  const toggleList = useSidebarView((s) => s.toggleList);
  const reveal = useSidebarView((s) => (s.reveal?.projectId === project.id ? s.reveal.nonce : null));
  const folderRef = useRef<HTMLDivElement>(null);
  const bodyId = useId();
  const menuItems = projectMenuItems(model, context);
  const contextMenu = useTwContextMenu({ items: menuItems, 'aria-label': `Проект ${project.name}` });
  const pending = context.pendingKeys.has(project.id);
  const hidden = rows.length - shown;

  useEffect(() => {
    const element = folderRef.current;
    if (reveal === null || !element) return;
    element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    element.classList.remove('tw-flash');
    void element.offsetWidth;
    element.classList.add('tw-flash');
  }, [reveal]);

  return (
    <div ref={folderRef} className="tw-sfolder" data-project-id={project.id}>
      <div
        {...contextMenu.bind}
        className={cx('tw-row tw-srow tw-sfolder-head', (contextMenu.open || pending) && 'tw-srow-held')}
      >
        <button
          type="button"
          className="tw-srow-main"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          onClick={() => toggleProject(project.id)}
        >
          <span className="tw-srow-lead tw-sfolder-lead">
            <ProjectTile project={project} />
            <ChevronRight className="tw-sfolder-chevron" aria-hidden="true" />
          </span>
          <span className="tw-row-title">{project.name}</span>
          {summary && (
            <span
              className={cx('tw-sfolder-summary', `tw-sfolder-summary-${summary.status}`)}
              title={`${STATUS_LABEL[summary.status]}: ${summary.count}`}
            >
              <span className={cx('tw-row-dot', `tw-row-dot-${summary.status}`)} aria-hidden="true" />
              {summary.count}
            </span>
          )}
          {!summary && rows.length > 0 && <span className="tw-sfolder-count">{rows.length}</span>}
        </button>
        <span className="tw-srow-actions">
          {pending ? (
            <span className="tw-srow-spinner">
              <TwSpinner label="Сохраняем" />
            </span>
          ) : (
            <>
              <TwMenuButton
                items={newConversationMenuItems(context, project.id)}
                menuLabel={`Новый диалог в проекте ${project.name}`}
                align={LAYER_ALIGN.end}
                className="tw-srow-more"
                aria-label={`Новый диалог в проекте ${project.name}`}
                title="Новый диалог в проекте"
                disabled={context.busy}
              >
                <Plus />
              </TwMenuButton>
              <TwMenuButton
                items={menuItems}
                menuLabel={`Проект ${project.name}`}
                align={LAYER_ALIGN.end}
                className="tw-srow-more"
                aria-label={`Действия с проектом ${project.name}`}
                title="Действия с проектом"
              >
                <MoreHorizontal />
              </TwMenuButton>
            </>
          )}
        </span>
        {contextMenu.menu}
      </div>
      {!collapsed && (
        <div id={bodyId} className="tw-sfolder-body">
          {rows.slice(0, shown).map((row) => (
            <ConversationRow key={row.ref} row={row} nested />
          ))}
          {rows.length === 0 && (
            <p className="tw-sfolder-empty" title="Перенеси сюда диалог через «⋯» или начни новый через «+»">
              Пока пусто
            </p>
          )}
          {hidden > 0 && (
            <button type="button" className="tw-more tw-sfolder-more" onClick={() => toggleList(project.id)}>
              Показать ещё {hidden}
            </button>
          )}
          {hidden === 0 && shown > PROJECT_PAGE && (
            <button type="button" className="tw-more tw-sfolder-more" onClick={() => toggleList(project.id)}>
              Свернуть список
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default ProjectFolder;
