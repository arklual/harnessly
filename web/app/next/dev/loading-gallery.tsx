// What does not load, and what takes the place of a skeleton (TCK-3156): ?dev=loading with the installation's next-ui
// feature. ?scene=<id>&theme=light|dark&lang=en|ru pick one; the scenes without an id show the failure variants.
//
//   variants        the three sizes of the failed state (page, pane, inline) with their «Повторить»
//   designly-error  the library did not come
//   designly-swap   the skeleton, then the cards: window.__anims has the animations running after the swap
//   plan | files | machine   the right pane's tools that did not load
//   older           the feed's top after an older page failed
//   limits          the composer's chip with limits that did not come
// Each retry answers after a pause and the scene goes on to its loaded state. Never part of a production path.
import '@/next/styles/tokens.css';
import '@/next/styles/base.css';
import '@/next/styles/shell.css';
import '@/next/styles/ui.css';
import '@/next/styles/chat.css';
import '@/next/styles/pane.css';
import '@/next/styles/charts.css';
import '@/next/styles/limits.css';
import '@/next/dev/loading-gallery.css';

import { useEffect, useState, type ReactNode } from 'react';
import { pinLocale } from '@/next/i18n';
import { useTheme } from '@/platform/theme';
import DesignlyHome, { DESIGN_KIND, type IDesignCard } from '@/next/features/designly/designly-home';
import Feed from '@/next/features/chat/feed';
import LimitsChip from '@/next/features/limits/limits-chip';
import FilesView from '@/next/features/pane/files-view';
import MachineView from '@/next/features/pane/machine-view';
import PlanView from '@/next/features/pane/plan-view';
import LoadFailed, { LOAD_FAILED_SIZE } from '@/next/ui/load-failed';
import type { MachineProc } from '@/next/protocol/v2';
import type { TPending } from '@/next/ui/use-pending-list';

const params = new URLSearchParams(window.location.search);
const SCENE = params.get('scene') ?? 'variants';
const SWAP_AFTER_MS = Number(params.get('ms') ?? 1600);
const ANSWER_MS = 900;

const later = <T,>(value: T, ms = ANSWER_MS) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

const Box = ({ label, children, tall = false }: { label: string; children: ReactNode; tall?: boolean }) => (
  <div className="hx-lg__box" data-tall={tall || undefined}>
    <div className="hx-lg__label">{label}</div>
    <div className="hx-lg__body">{children}</div>
  </div>
);

const cards = (now: number): IDesignCard[] =>
  [
    'Лендинг для фестиваля',
    'Слайды: итоги квартала',
    'Дизайн-система Ticksly',
    'Личный кабинет организатора',
    'Мобильное меню',
    'Письмо-приглашение',
  ].map((title, i) => ({
    id: `d${i}`,
    title,
    boards: 2 + i,
    updatedAt: now - (i + 1) * 3_600_000,
    image: null,
    kind: i === 1 ? DESIGN_KIND.slides : i === 2 ? DESIGN_KIND.ds : DESIGN_KIND.site,
    pinned: i === 0,
    drawing: false,
    owner: null,
  }));

const noop = () => undefined;
const VOICE = { recording: null, onCancel: noop, onFinish: noop };

/** Samples the animations that run on the page for a second after the cards came: a second entrance would show here. */
const watchAnimations = () => {
  const started = performance.now();
  const seen: { at: number; names: string[] }[] = [];
  (window as unknown as { __anims: typeof seen }).__anims = seen;
  const tick = () => {
    const at = Math.round(performance.now() - started);
    const names = document
      .getAnimations()
      .map((a) => (a as CSSAnimation).animationName)
      .filter((name): name is string => typeof name === 'string' && name !== '');
    seen.push({ at, names });
    if (at < 1200) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const DesignlyScene = ({ fail }: { fail: boolean }) => {
  const [now] = useState(() => Date.now());
  const [list, setList] = useState<IDesignCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (fail) {
      const timer = setTimeout(() => setError('Нет связи с машиной'), 300);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      setList(cards(now));
      watchAnimations();
    }, SWAP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [fail, now]);
  return (
    <DesignlyHome
      cards={list}
      error={error}
      now={now}
      systems={[]}
      onCreate={() => later(undefined)}
      onPin={() => later(undefined)}
      onOpen={noop}
      onRetry={() => {
        setError(null);
        void later(null).then(() => setList(cards(now)));
      }}
      brief=""
      onBrief={noop}
      picker={null}
      voice={VOICE}
    />
  );
};

const PLAN_TASKS = [
  { id: '1', subject: 'Прочитать как грузятся панели', status: 'completed' as const },
  { id: '2', subject: 'Свести ошибки к одному виду', status: 'in_progress' as const },
  { id: '3', subject: 'Проверить обрыв связи', status: 'pending' as const },
];

const PlanScene = () => {
  const [state, setState] = useState<'failed' | 'loading' | 'ready'>('failed');
  return (
    <PlanView
      tasks={state === 'ready' ? PLAN_TASKS : null}
      error={state === 'failed' ? 'Нет ответа от машины' : null}
      onRetry={() => {
        setState('loading');
        void later('ready' as const).then(setState);
      }}
    />
  );
};

const FilesScene = () => {
  const [state, setState] = useState<'failed' | 'loading' | 'ready'>('failed');
  return (
    <FilesView
      root="/home/coder/workspace/harnessly"
      path=""
      listing={
        state === 'ready'
          ? {
              path: '',
              entries: [
                { name: 'web', path: 'web', kind: 'directory' },
                { name: 'README.md', path: 'README.md', kind: 'file' },
              ],
              truncated: false,
            }
          : null
      }
      file={null}
      editor={null}
      error={state === 'failed' ? 'Нет связи с машиной' : null}
      opening="folder"
      onRetry={() => {
        setState('loading');
        void later('ready' as const).then(setState);
      }}
      onOpen={noop}
    />
  );
};

const NO_PROCS: ReadonlySet<string> = new Set();
const NO_PENDING: ReadonlyMap<string, TPending> = new Map();

const MachineScene = () => (
  <MachineView
    name="runner-2"
    stats={null}
    error="Нет ответа от машины"
    onRetry={noop}
    pending={NO_PENDING}
    hidden={NO_PROCS}
    onStop={(proc: MachineProc) => void proc}
  />
);

const OlderScene = () => {
  const [startedAt] = useState(() => Date.now());
  return (
    <div className="hx-lg__body">
      <Feed
        items={[]}
        hasOlder
        loadingOlder={false}
        olderFailed="Нет связи с машиной"
        onLoadOlder={noop}
        density="compact"
        offline
        enterAfter={startedAt}
        machineName="runner-2"
        onOpenFile={noop}
        onLoadSteps={() => Promise.resolve(true)}
        onContinueTurn={() => Promise.resolve()}
        onRetryTurn={() => Promise.resolve()}
        onRetryMessage={() => Promise.resolve()}
        onDeleteMessage={() => Promise.resolve()}
      />
    </div>
  );
};

const Variants = () => (
  <div className="hx-lg" data-cols="2">
    <Box label="page">
      <LoadFailed
        size={LOAD_FAILED_SIZE.page}
        title="Не удалось загрузить библиотеку"
        reason="Нет связи с машиной"
        onRetry={() => later(null, 2500)}
      />
    </Box>
    <Box label="pane">
      <LoadFailed
        title="План не загрузился"
        reason="Нет ответа от машины"
        onRetry={() => later(null, 2500)}
      />
    </Box>
    <Box label="inline">
      <LoadFailed
        size={LOAD_FAILED_SIZE.inline}
        title="Чаты не загрузились"
        reason="Машина не отвечает"
        onRetry={() => later(null, 2500)}
      />
    </Box>
    <Box label="limits">
      <LimitsChip view={{ state: 'failed', provider: 'claude', onRetry: () => later(undefined) }} />
    </Box>
  </div>
);

const Gallery = () => {
  const { setTheme } = useTheme();
  useEffect(() => {
    const theme = params.get('theme');
    if (theme === 'dark' || theme === 'light') setTheme(theme);
    const lang = params.get('lang');
    pinLocale(lang === 'en' || lang === 'ru' ? lang : null);
  }, [setTheme]);

  if (SCENE === 'designly-error' || SCENE === 'designly-swap')
    return (
      <div className="hx-lg">
        <Box label={SCENE} tall>
          <DesignlyScene fail={SCENE === 'designly-error'} />
        </Box>
      </div>
    );
  if (SCENE === 'panes')
    return (
      <div className="hx-lg" data-cols="2">
        <Box label="plan">
          <PlanScene />
        </Box>
        <Box label="files">
          <FilesScene />
        </Box>
        <Box label="machine">
          <MachineScene />
        </Box>
        <Box label="older" tall>
          <OlderScene />
        </Box>
      </div>
    );
  return <Variants />;
};

export default Gallery;
