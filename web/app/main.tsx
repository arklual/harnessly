import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@/styles/base.css';
import '@/components/ui/ui.css';
import '@/styles/hl-tokens.css';
import '@/styles/hl.css';
import '@/styles/hl-links.css';
import '@/styles/hl-stats.css';
import '@/styles/hl-ui.css';
import '@/styles/hl-launch.css';
import '@/styles/hl-commands.css';
import '@/styles/hl-command-output.css';
import '@/styles/hl-economics.css';
import '@/styles/hl-preview.css';
import '@/styles/hl-preview-device.css';
import '@/styles/hl-pane.css';
import '@/styles/hl-devtools.css';
import '@/styles/hl-share.css';
import '@/styles/hl-sidebar.css';
import '@/styles/hl-design-library.css';
import '@/styles/hl-design-home.css';
import '@/styles/hl-notifications.css';
import '@/styles/hl-composer.css';
import '@/styles/hl-text-annotation.css';
import '@/styles/hl-side-chat.css';
import '@/styles/hl-docs.css';
import '@/styles/hl-checkpoints.css';
import '@/styles/hl-gallery.css';
import '@xterm/xterm/css/xterm.css';

import { StrictMode, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'sonner';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/ru';

import { ThemeProvider, useTheme } from '@/platform/theme';
import { useRouter } from '@/platform/router';
import { appFetch } from '@/lib/app-path';
import Workspace from '@/pages/workspace';
import DocViewerPage from '@/pages/docs/[slug]';

const Docs = DocViewerPage as unknown as ComponentType<Record<string, unknown>>;
const Shell = Workspace as unknown as ComponentType<Record<string, unknown>>;

dayjs.extend(relativeTime);
dayjs.locale('ru');

type TBootstrap = Record<string, unknown>;

const useBootstrap = (): TBootstrap | null => {
  const [data, setData] = useState<TBootstrap | null>(null);
  useEffect(() => {
    let alive = true;
    void appFetch('/api/platform/bootstrap')
      .then((r) => (r.ok ? (r.json() as Promise<TBootstrap>) : {}))
      .catch(() => ({}))
      .then((body) => {
        if (alive) setData(body);
      });
    return () => {
      alive = false;
    };
  }, []);
  return data;
};

const ThemedToaster = () => {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      position="top-right"
      theme={resolvedTheme}
      className="tw-toaster"
      closeButton
      visibleToasts={4}
      expand
      offset={{ top: 14, right: 16, bottom: 24, left: 16 }}
    />
  );
};

const App = () => {
  const { pathname } = useRouter();
  const boot = useBootstrap();
  if (!boot) return null;
  const props = ((boot.props as Record<string, unknown> | undefined) ?? boot) as Record<string, unknown>;
  return (
    <>
      {pathname === '/docs/[slug]' ? <Docs {...props} /> : <Shell {...props} />}
      <ThemedToaster />
    </>
  );
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </StrictMode>,
  );
}
