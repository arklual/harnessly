// The chat's right column on made-up data, for the eye and for screenshots (TCK-3156): ?dev=rail with the installation's
// next-ui feature. ?theme=light|dark&lang=en|ru pick the look. The recap, five subagents (two running, three over) and a
// command, as the column draws them. Never part of a production path.
import '@/next/styles/tokens.css';
import '@/next/styles/base.css';
import '@/next/styles/shell.css';
import '@/next/styles/ui.css';
import '@/next/styles/icons.css';
import '@/next/styles/background.css';
import '@/next/dev/rail-gallery.css';

import { useEffect } from 'react';
import { useRouter } from '@/platform/router';
import { pinLocale } from '@/next/i18n';
import BackgroundPanel from '@/next/features/background/background-panel';
import type { BackgroundTask, ConvId, Effort } from '@/next/protocol/v2';

type TTheme = 'light' | 'dark';

const CONV = 'tab-gallery' as ConvId;
const MIN = 60_000;
const NOW = Date.now();
const NO_STOPPING: ReadonlySet<string> = new Set();

const task = (
  id: string,
  title: string,
  patch: Partial<BackgroundTask> & { model?: string; effort?: Effort },
): BackgroundTask => ({
  id,
  conversationId: CONV,
  kind: 'subagent',
  title,
  startedAt: NOW - 5 * MIN,
  endedAt: null,
  status: 'running',
  devServer: false,
  stoppable: true,
  outputPath: null,
  model: 'claude-sonnet-5-5',
  effort: 'high',
  last: 'Bash · cd /home/coder/workspace/harnessly/.worktrees/tck-3156-railmin',
  ...patch,
});

const TASKS: BackgroundTask[] = [
  task('a1', 'Apps section redesign (More menu)', { startedAt: NOW - 33 * MIN - 37_000 }),
  task('a2', 'Stand + screenshots for 0.15.19', { startedAt: NOW - 63 * MIN }),
  task('a3', 'Harden peer envelope', {
    status: 'done',
    startedAt: NOW - 20 * MIN,
    endedAt: NOW - 20 * MIN + 2 * MIN + 13_000,
    last: 'Конверт ужесточён, всё зелёное',
  }),
  task('a4', 'Runtime honesty: F5 replay, native fallbacks', {
    status: 'done',
    startedAt: NOW - 50 * MIN,
    endedAt: null,
    last: 'Оба фикса сделаны и закоммичены',
  }),
  task('a5', 'Codex gaps: login, model switch, usage', {
    status: 'done',
    startedAt: NOW - 70 * MIN,
    endedAt: null,
    last: 'Сделаны пункты 1, 3 и 4',
  }),
  task('c1', 'npm run dev', {
    kind: 'command',
    model: undefined,
    effort: undefined,
    last: 'ready in 412 ms',
  }),
];

const RECAP = {
  text: 'Выкатываем большой релиз 0.15.19 со всеми фичами. MR !107 стоит на автомерже, после зелёного CI тег и выкат в прод пойдут сами, ориентир по времени около часа.',
  at: NOW - 60 * MIN,
};

const RailGallery = () => {
  const { query } = useRouter();
  const theme: TTheme = query.theme === 'dark' ? 'dark' : 'light';
  const lang = query.lang === 'en' ? 'en' : 'ru';
  pinLocale(lang);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
  }, [theme]);
  return (
    <div className="hx-root hx-rail-gallery">
      <BackgroundPanel
        tasks={TASKS}
        recap={RECAP}
        shown
        now={NOW}
        stopping={NO_STOPPING}
        onStop={() => undefined}
      />
    </div>
  );
};

export default RailGallery;
