// A document of a type an installed app adds, /designly/doc/<id>: asks the runtime what to open it with (kinds/open, which
// also brings an older document up to the app's format) and shows the app's editor in it, through the same frame as any
// view, with the document as its target. A document the app cannot edit says why instead.
import { useEffect, useState } from 'react';
import AppFrame from '@/next/features/app-views/app-frame';
import { useInstalledApps } from '@/next/features/app-views/api';
import AppMain from '@/next/features/app-main/app-main';
import { PLACEMENT } from '@/next/features/app-main/placement';
import { NeedsApp, ReadOnly } from '@/next/features/app-doc/app-doc-notice';
import {
  loadKindDocs,
  openKindDocument,
  type IKindDoc,
  type IKindOpen,
} from '@/next/features/app-catalog/api';
import type { MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE, routePath } from '@/next/routes/routes';
import { useTabTitle } from '@/next/stores/tabs';
import { t } from '@/next/i18n';

interface IAppDocPageProps {
  machine: MachineId;
  id: string;
  onOpenDrawer: () => void;
}

/** What the runtime said, or why it could not; null while it is asked. */
type TOpening = { k: 'opened'; open: IKindOpen; doc: IKindDoc | null } | { k: 'failed'; message: string };

const AppDocPage = ({ machine, id, onOpenDrawer }: IAppDocPageProps) => {
  const { list, error } = useInstalledApps(machine);
  const [opening, setOpening] = useState<TOpening | null>(null);

  useEffect(() => {
    let live = true;
    // The title comes from the list of documents; the opening is what decides, so a list that fails does not stop it.
    Promise.all([openKindDocument(machine, id), loadKindDocs(machine).catch(() => [] as IKindDoc[])]).then(
      ([open, docs]) =>
        live && setOpening({ k: 'opened', open, doc: docs.find((d) => d.document === id) ?? null }),
      (e: Error) => live && setOpening({ k: 'failed', message: e.message }),
    );
    return () => {
      live = false;
    };
  }, [machine, id]);

  const doc = opening?.k === 'opened' ? opening.doc : null;
  useTabTitle(routePath({ kind: ROUTE.appDoc, id }), doc?.title ?? null);

  const shell = (stage: React.ReactNode) => (
    <AppMain
      title={doc?.title ?? ''}
      chatTitle={null}
      placement={PLACEMENT.left}
      float={null}
      onPlacement={() => undefined}
      onFloat={() => undefined}
      onBack={null}
      onOpenDrawer={onOpenDrawer}
      menu={[]}
      stage={stage}
      chat={null}
      island={null}
      inspector={null}
    />
  );

  const message = (text: string) => shell(<p className="hx-appview__error">{text}</p>);
  const wait = shell(<div className="hx-appview__wait" aria-busy="true" />);

  if (error) return message(error);
  if (opening === null || list === null) return wait;
  if (opening.k === 'failed') return message(`${t('next.appdoc.failed')}: ${opening.message}`);

  const { open } = opening;
  if (open.needsApp) {
    return shell(
      <NeedsApp app={doc?.kindTitle ?? open.kind} onOpenApps={() => goTo({ kind: ROUTE.apps })} />,
    );
  }
  if (open.readOnly) return shell(<ReadOnly code={open.code} reason={open.reason} />);

  const app = list.apps.find((a) => a.id === open.app) ?? null;
  const view = app?.views.find((v) => v.id === open.editor) ?? null;
  if (!app || !view || !open.target?.startsWith('sinopia.')) return message(t('next.appdoc.noView'));
  return shell(
    <AppFrame
      machine={machine}
      app={app}
      view={view}
      target={open.target as `sinopia.${string}`}
      viewPort={list.viewPort}
      conversation={null}
      document={id}
    />,
  );
};

export default AppDocPage;
