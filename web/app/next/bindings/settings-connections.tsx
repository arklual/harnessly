// Settings → Connections on the machine the person has open: the list read when the page opens, every change taken
// only from the machine's answer (a refused one leaves the list as it was).
import { useCallback, useEffect, useState } from 'react';
import { pageText } from '@/next/bindings/outcome';
import {
  checkConnection,
  connectLink,
  detectLink,
  isConnRefusal,
  loadConnections,
  makePrimary,
  removeConnection,
  renameConnection,
  type IConn,
  type TConnOutcome,
} from '@/next/features/connections/api';
import ConnectionsSection from '@/next/features/connections/connections-section';
import { reasonText, withConn, withPrimary } from '@/next/features/connections/model';
import type { MachineId } from '@/next/protocol/v2';

type TLoad = { k: 'loading' } | { k: 'failed'; text: string } | { k: 'ready'; conns: readonly IConn[] };

/** An answer as the words of why it was not taken, or the value. */
const outcome = <T,>(res: TConnOutcome<T>): { value: T } | { error: string } => {
  if (!('ok' in res)) return { error: pageText(res) };
  if (isConnRefusal(res.value)) return { error: reasonText(res.value.refused) };
  return { value: res.value };
};

export const ConnectionsPage = ({ machine }: { machine: MachineId }) => {
  const [state, setState] = useState<TLoad>({ k: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void loadConnections(machine).then((res) => {
      if (!live) return;
      const got = outcome(res);
      if ('value' in got) setState({ k: 'ready', conns: got.value });
      else setState((cur) => (cur.k === 'ready' ? cur : { k: 'failed', text: got.error }));
    });
    return () => {
      live = false;
    };
  }, [machine, attempt]);

  const retry = useCallback(() => {
    setState({ k: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  /** Takes the machine's answer into the list. */
  const change = (next: (conns: readonly IConn[]) => readonly IConn[]) =>
    setState((cur) => (cur.k === 'ready' ? { k: 'ready', conns: next(cur.conns) } : cur));

  /** One connection's change: the answer replaces its row. */
  const replaced = async (res: Promise<TConnOutcome<IConn>>): Promise<string | null> => {
    const got = outcome(await res);
    if ('error' in got) return got.error;
    change((conns) => withConn(conns, got.value));
    return null;
  };

  return (
    <ConnectionsSection
      connections={state.k === 'ready' ? state.conns : null}
      failed={state.k === 'failed' ? { reason: state.text, onRetry: retry } : null}
      onDetect={async (url) => {
        const got = outcome(await detectLink(machine, url));
        return 'error' in got ? { error: got.error } : { detection: got.value };
      }}
      onConnect={(input) => replaced(connectLink(machine, input))}
      onCheck={(id) => replaced(checkConnection(machine, id))}
      onRename={(id, name) => replaced(renameConnection(machine, id, name))}
      onPrimary={async (id) => {
        const got = outcome(await makePrimary(machine, id));
        if ('error' in got) return got.error;
        change((conns) => withPrimary(conns, got.value));
        return null;
      }}
      onRemove={async (id) => {
        const got = outcome(await removeConnection(machine, id));
        if ('error' in got) return got.error;
        change((conns) => conns.filter((conn) => conn.id !== id));
        return null;
      }}
    />
  );
};
