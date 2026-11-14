// The pages the shell opens by address, each in its own chunk (HRN-1471). Imported directly they all came with the
// first frame: Sinopia Design, the review with CodeMirror, the settings and the apps' pages were 2.2 of the 3.7 MB of
// the shell's chunk an iPhone parses before it draws the chat. Now a page comes the first time it is opened, with a
// skeleton while it does, and a chunk that does not come says so with a retry (LazyView).
import type { ComponentType } from 'react';
import LazyView from '@/next/ui/lazy-view';
import { Delayed, Skeleton } from '@/next/ui/skeleton';
import { t } from '@/next/i18n';

const FALLBACK = (
  <Delayed>
    <Skeleton className="hx-lscreen__sk" />
  </Delayed>
);

// The load is made once per page, outside the component: LazyView keeps its lazy component per this function.
const later =
  <P extends object>(load: () => Promise<{ default: ComponentType<P> }>) =>
  (props: P) => (
    <LazyView load={load} props={props} fallback={FALLBACK} title={t('next.load.screen')} size="page" />
  );

export const AppMainPage = later(() => import('@/next/bindings/app-main'));
export const ReviewAppPage = later(() => import('@/next/bindings/review-app'));
export const AppAboutPage = later(() => import('@/next/bindings/app-page'));
export const AppDocPage = later(() => import('@/next/bindings/app-doc'));
export const AppsListPage = later(() => import('@/next/bindings/apps-list'));
export const HelpPage = later(() => import('@/next/bindings/help'));
export const AppsScreen = later(() => import('@/next/bindings/apps'));
export const SettingsScreen = later(() => import('@/next/bindings/settings'));
export const DesignlyView = later(() => import('@/next/bindings/designly'));
export const DesignlySite = later(() => import('@/next/bindings/designly-site'));
export const KitPage = later(() => import('@/next/bindings/kit-page'));
export const InviteAccept = later(() => import('@/next/features/designly/access/invite-accept'));
