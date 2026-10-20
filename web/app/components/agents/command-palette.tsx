import { useState } from 'react';
import {
  ArrowLeft,
  ChartColumnBig,
  FolderInput,
  Palette,
  FolderMinus,
  FolderPlus,
  Moon,
  PanelLeft,
  PanelRight,
  Pin,
  PinOff,
  Search,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { TwSpinner } from '@/components/agents/ui';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command';
import ProviderIcon, { PROVIDER_LABELS } from '@/components/agents/provider-icon';
import ProjectTile from '@/components/agents/sidebar/project-tile';
import { organizerActions, useModKey } from '@/components/agents/sidebar/organizer-actions';
import { useSidebarContext } from '@/components/agents/sidebar/sidebar-context';
import { newConversationOptions, type TNewConversationKind } from '@/lib/hl-new-conversation';
import { cleanConversationTitle, type Conversation } from '@/lib/hl-conversations';
import type { TConversationRef } from '@/lib/hl-organizer';
import type { ISidebarModel } from '@/lib/hl-sidebar-model';
import useTranscriptSearch, { type ITranscriptSearchHit } from '@/hooks/use-transcript-search';

/** \u0001/\u0002 wrap the matched words in a ts_headline snippet; never HTML from the stored text itself. */
const renderSnippet = (snippet: string) => {
  const parts = snippet.split(/[\u0001\u0002]/);
  return parts.map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : <span key={i}>{part}</span>));
};

const roleLabel: Record<ITranscriptSearchHit['role'], string> = { user: 'Вы', assistant: 'Агент' };

interface ICommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversations: Conversation[];
  model: ISidebarModel;
  /** The conversation on screen: «Действия с текущим» act on it. */
  current: Conversation | null;
  theme: 'light' | 'dark';
  onCreate: (kind: TNewConversationKind) => void;
  onRevealProject: (projectId: string) => void;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onOpenStats: () => void;
  onOpenEfficiency?: () => void;
  efficiencyAlert?: boolean;
  onOpenDesign?: () => void;
  /** Opened already switched to «Поиск по разговорам» (the sidebar's search field). */
  initialMode?: 'default' | 'search';
  /** A search hit was picked: open the conversation it belongs to (when the tab is still tracked) and jump to that moment. */
  onOpenSearchHit?: (item: Conversation, atIso: string | null) => void;
}

const CommandPalette = ({
  open,
  onOpenChange,
  conversations,
  model,
  current,
  theme,
  onCreate,
  onRevealProject,
  onToggleTheme,
  onToggleSidebar,
  onToggleInspector,
  onOpenStats,
  onOpenEfficiency,
  efficiencyAlert = false,
  onOpenDesign,
  initialMode = 'default',
  onOpenSearchHit,
}: ICommandPaletteProps) => {
  const context = useSidebarContext();
  const modKey = useModKey();
  const { organizer } = context;
  const [mode, setMode] = useState<'default' | 'search'>(initialMode);
  const [searchQuery, setSearchQuery] = useState('');
  const search = useTranscriptSearch(mode === 'search' ? searchQuery : '');
  // Re-enter at `initialMode` every time the dialog opens: adjusted during render (React's
  // documented pattern for resetting state on a prop change) rather than in an effect, so
  // the reset lands in the same render as the open, never one frame late.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMode(initialMode);
      setSearchQuery('');
    }
  }
  const run = (action: () => void) => {
    onOpenChange(false);
    action();
  };
  const openHit = (hit: ITranscriptSearchHit) => {
    const match =
      conversations.find((c) => c.machineId === hit.machineId && c.jsonlPath === hit.path) ?? null;
    if (!match || !onOpenSearchHit) return;
    run(() => onOpenSearchHit(match, hit.recordedAt));
  };
  const currentRef =
    current && current.key !== 'shared' && current.id !== 'new' ? (current.key as TConversationRef) : null;
  const currentPinned = currentRef ? (organizer?.pins.includes(currentRef) ?? false) : false;
  const currentProjectId = currentRef ? (organizer?.assignments[currentRef] ?? null) : null;

  if (mode === 'search') {
    return (
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
        title="Поиск по разговорам"
        description="Ищет по вашим прошлым сообщениям и ответам агента"
        className="tw-palette"
      >
        <Command shouldFilter={false} loop>
          <div className="tw-palette-search-head">
            <button
              type="button"
              className="tw-icon-button"
              aria-label="Назад к командам"
              onClick={() => setMode('default')}
            >
              <ArrowLeft />
            </button>
            <span className="tw-palette-search-title">Поиск по разговорам</span>
          </div>
          <CommandInput
            autoFocus
            value={searchQuery}
            onValueChange={setSearchQuery}
            placeholder="Слово или фраза из переписки…"
          />
          <CommandList className="tw-palette-list">
            {searchQuery.trim().length < 2 && <CommandEmpty>Введите хотя бы два символа</CommandEmpty>}
            {searchQuery.trim().length >= 2 && search.loading && !search.hits.length && (
              <div className="tw-palette-search-status">
                <TwSpinner /> Ищем…
              </div>
            )}
            {search.error && <div className="tw-palette-search-status">{search.error}</div>}
            {!search.loading && !search.error && searchQuery.trim().length >= 2 && !search.hits.length && (
              <CommandEmpty>Ничего не нашлось</CommandEmpty>
            )}
            {search.hits.length > 0 && (
              <CommandGroup heading="Найдено">
                {search.hits.map((hit) => (
                  <CommandItem
                    key={`${hit.fileId}:${hit.byteOffset}`}
                    value={`${hit.fileId}:${hit.byteOffset}`}
                    onSelect={() => openHit(hit)}
                    className="tw-palette-search-item"
                  >
                    <ProviderIcon provider={hit.provider} size="sm" />
                    <span className="tw-palette-search-body">
                      <span className="tw-palette-title">{hit.aiTitle || hit.path.split('/').pop()}</span>
                      <span className="tw-palette-search-snippet">
                        <span className="tw-palette-search-role">{roleLabel[hit.role]}:</span>{' '}
                        {renderSnippet(hit.snippet)}
                      </span>
                    </span>
                    <span className="tw-palette-hint">
                      {hit.machineName}
                      {hit.recordedAt
                        ? ` · ${new Date(hit.recordedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                        : ''}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    );
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Поиск и команды"
      description="Найди диалог или выполни действие"
      className="tw-palette"
    >
      <Command loop>
        <CommandInput placeholder="Найти диалог, проект или команду…" />
        <CommandList className="tw-palette-list">
          <CommandEmpty>Ничего не нашлось</CommandEmpty>
          <CommandGroup heading="Поиск">
            <CommandItem value="поиск по разговорам сообщениям истории" onSelect={() => setMode('search')}>
              <Search />
              <span>Поиск по разговорам</span>
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="Начать">
            {newConversationOptions(context.features).map((option) => (
              <CommandItem
                key={option.kind}
                value={`новый ${option.title} ${option.hint}`}
                onSelect={() => run(() => onCreate(option.kind))}
              >
                <ProviderIcon provider={option.kind} size="sm" />
                <span>Новый: {option.title}</span>
                <span className="tw-palette-hint">{option.hint}</span>
              </CommandItem>
            ))}
            {organizer && (
              <CommandItem value="новый проект папка" onSelect={() => run(() => context.onNewProject())}>
                <FolderPlus />
                <span>Новый проект</span>
              </CommandItem>
            )}
          </CommandGroup>
          {model.pinned.length > 0 && (
            <CommandGroup heading="Закреплённые">
              {model.pinned.map((row) => {
                const title = row.conversation ? cleanConversationTitle(row.conversation.title) : 'Диалог';
                return (
                  <CommandItem
                    key={row.ref}
                    value={`закреп ${title} ${row.ref}`}
                    onSelect={() => run(() => context.onOpenRow(row))}
                  >
                    <ProviderIcon
                      provider={row.conversation ? row.conversation.provider : 'terminal'}
                      size="sm"
                    />
                    <span className="tw-palette-title">{title}</span>
                    {row.hotkey && (
                      <CommandShortcut>
                        {modKey}
                        {row.hotkey}
                      </CommandShortcut>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}
          {model.projects.length > 0 && (
            <CommandGroup heading="Проекты">
              {model.projects.map(({ project, rows }) => (
                <CommandItem
                  key={project.id}
                  value={`проект ${project.name} ${project.id}`}
                  onSelect={() => run(() => onRevealProject(project.id))}
                >
                  <ProjectTile project={project} size="sm" />
                  <span className="tw-palette-title">{project.name}</span>
                  <span className="tw-palette-hint">
                    {rows.length ? `${rows.length} в проекте` : 'пусто'}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {conversations.length > 0 && (
            <CommandGroup heading="Диалоги">
              {conversations.slice(0, 60).map((item) => {
                const title = cleanConversationTitle(item.title);
                const project = model.projectOf(item.key);
                const hint = [
                  project?.name,
                  PROVIDER_LABELS[item.provider] ?? item.provider,
                  item.machineName,
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <CommandItem
                    key={item.key}
                    value={`${title} ${project?.name ?? ''} ${item.key}`}
                    onSelect={() => run(() => context.onSelect(item))}
                  >
                    <ProviderIcon provider={item.provider} size="sm" />
                    <span className="tw-palette-title">{title}</span>
                    <span className="tw-palette-hint">{hint}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}
          {currentRef && organizer && (
            <CommandGroup heading="Действия с текущим">
              <CommandItem
                value={currentPinned ? 'открепить текущий' : 'закрепить текущий'}
                onSelect={() =>
                  run(
                    () =>
                      void (currentPinned
                        ? organizerActions.unpin(currentRef)
                        : organizerActions.pin(currentRef)),
                  )
                }
              >
                {currentPinned ? <PinOff /> : <Pin />}
                <span>{currentPinned ? 'Открепить' : 'Закрепить'}</span>
              </CommandItem>
              {organizer.projects
                .filter((project) => project.id !== currentProjectId)
                .map((project) => (
                  <CommandItem
                    key={project.id}
                    value={`переместить в проект ${project.name}`}
                    onSelect={() => run(() => void organizerActions.assign([currentRef], project.id))}
                  >
                    <FolderInput />
                    <span>Переместить в «{project.name}»</span>
                  </CommandItem>
                ))}
              <CommandItem
                value="переместить в новый проект"
                onSelect={() => run(() => context.onNewProject([currentRef]))}
              >
                <FolderPlus />
                <span>Переместить в новый проект…</span>
              </CommandItem>
              {currentProjectId && (
                <CommandItem
                  value="убрать из проекта"
                  onSelect={() => run(() => void organizerActions.assign([currentRef], null))}
                >
                  <FolderMinus />
                  <span>Убрать из проекта</span>
                </CommandItem>
              )}
            </CommandGroup>
          )}
          <CommandGroup heading="Вид">
            <CommandItem
              value="статистика токены промпты графики использование"
              onSelect={() => run(onOpenStats)}
            >
              <ChartColumnBig />
              <span>Статистика</span>
            </CommandItem>
            {onOpenEfficiency && (
              <CommandItem
                value="эффективность харнес изменения компоненты гипотезы прогоны контекст"
                onSelect={() => run(onOpenEfficiency)}
              >
                <TrendingUp />
                <span>Эффективность</span>
                {efficiencyAlert && (
                  <span
                    className="ml-auto size-2 rounded-full bg-(--t-status-danger)"
                    role="img"
                    aria-label="Есть тревога для вас"
                  />
                )}
              </CommandItem>
            )}
            {onOpenDesign && (
              <CommandItem
                value="claude design дизайн холст проекты макеты доски библиотека"
                onSelect={() => run(onOpenDesign)}
              >
                <Palette />
                <span>Claude Design</span>
              </CommandItem>
            )}
            <CommandItem value="боковая панель диалоги" onSelect={() => run(onToggleSidebar)}>
              <PanelLeft />
              <span>Показать или скрыть диалоги</span>
              <CommandShortcut>⌘B</CommandShortcut>
            </CommandItem>
            <CommandItem
              value="правая панель субагенты артефакты изменения"
              onSelect={() => run(onToggleInspector)}
            >
              <PanelRight />
              <span>Показать или скрыть правую панель</span>
              <CommandShortcut>⌘.</CommandShortcut>
            </CommandItem>
            <CommandItem value="тема светлая тёмная" onSelect={() => run(onToggleTheme)}>
              {theme === 'dark' ? <Sun /> : <Moon />}
              <span>{theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}</span>
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
};

export default CommandPalette;
