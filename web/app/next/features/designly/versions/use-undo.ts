// «Назад» of the editor (HRN-1888): ⌘Z steps the project back to the point of its history before the one on screen,
// ⌘⇧Z forward again. A step is a restore (projectversions.go): what is there now is saved first, so nothing is lost,
// and its answer names that saved revision, which is where a step forward goes. The steps in a row remember where they
// came from; a change made since by anybody (a person, an agent) starts the chain anew.
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/next/i18n';
import type { MachineId } from '@/next/protocol/v2';
import { toast } from '@/next/features/designly/sdk/toast';
import {
  fetchProjectHistory,
  restoreProjectVersion,
  type IProjectHistory,
} from '@/next/features/designly/versions/versions-api';

/** A step back made: the point it went to and the revision saved just before it. */
export interface IUndoStep {
  to: string;
  before: string;
  /** The point the screen was on before the step (null: changes the history had not taken yet). */
  from: string | null;
}

export interface IUndoChain {
  /** The revision the last step of this chain made; null: no chain. */
  last: string | null;
  /** The point of the history the screen is on, as the chain knows it. */
  at: string | null;
  /** The steps back that a step forward can put back, the latest last. */
  undone: IUndoStep[];
}

export const NO_CHAIN: IUndoChain = { last: null, at: null, undone: [] };

/** The chain still holds when nothing came into the history since its last step. */
export const chainHolds = (chain: IUndoChain, history: IProjectHistory): boolean =>
  chain.last !== null && !history.unsaved && history.points[0]?.id === chain.last;

/** Where a step back goes: the point before the one on screen; null when the history has nothing older. */
export const backTarget = (
  chain: IUndoChain,
  history: IProjectHistory,
): { to: string; from: string | null } | null => {
  const points = history.points;
  if (!chainHolds(chain, history)) {
    if (history.unsaved) return points[0] ? { to: points[0].id, from: null } : null;
    return points[1] ? { to: points[1].id, from: points[0].id } : null;
  }
  const i = chain.at === null ? -1 : points.findIndex((p) => p.id === chain.at);
  if (i < 0 || !points[i + 1]) return null;
  return { to: points[i + 1].id, from: chain.at };
};

export interface IProjectUndo {
  back: () => void;
  forward: () => void;
  busy: boolean;
}

/**
 * `enabled`: the person edits the project on its machine. `onRestored` reloads the boards after a step. The keys are
 * heard on this window and from the board (`tk:undo` of client.js), from `boardOrigin` only.
 */
export const useProjectUndo = (
  machine: MachineId,
  id: string,
  enabled: boolean,
  boardOrigin: string | null,
  onRestored: () => void,
): IProjectUndo => {
  const chain = useRef<IUndoChain>(NO_CHAIN);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const restored = useRef(onRestored);
  useEffect(() => {
    restored.current = onRestored;
  });
  useEffect(() => {
    chain.current = NO_CHAIN;
  }, [machine, id]);

  const run = useCallback(
    async (step: (history: IProjectHistory) => Promise<boolean>) => {
      if (!enabled || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const history = await fetchProjectHistory(machine, id);
        if (await step(history)) restored.current();
      } catch (e) {
        toast(e instanceof Error ? e.message : t('next.versions.failed'), { tone: 'error' });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [enabled, machine, id],
  );

  const back = useCallback(() => {
    void run(async (history) => {
      const holds = chainHolds(chain.current, history);
      const target = backTarget(chain.current, history);
      if (target === null) {
        toast(t('next.undo.nothing'));
        return false;
      }
      const done = await restoreProjectVersion(machine, id, target.to);
      const undone = holds ? chain.current.undone : [];
      chain.current = {
        last: done.revision,
        at: target.to,
        undone: done.before ? [...undone, { to: target.to, before: done.before, from: target.from }] : [],
      };
      return true;
    });
  }, [run, machine, id]);

  const forward = useCallback(() => {
    void run(async (history) => {
      const step = chainHolds(chain.current, history) ? chain.current.undone.at(-1) : undefined;
      if (!step) {
        chain.current = NO_CHAIN;
        toast(t('next.undo.nothingForward'));
        return false;
      }
      const done = await restoreProjectVersion(machine, id, step.before);
      chain.current = {
        last: done.revision,
        at: step.from ?? step.before,
        undone: chain.current.undone.slice(0, -1),
      };
      return true;
    });
  }, [run, machine, id]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || !(event.metaKey || event.ctrlKey)) return;
      const redo =
        event.code === 'KeyY'
          ? event.shiftKey
            ? null
            : !event.metaKey
          : event.code === 'KeyZ'
            ? event.shiftKey
            : null;
      if (redo === null) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      // A tool with its own steps (the drawing's ⌘Z) takes the key first: it is ours only when nobody took it.
      window.setTimeout(() => {
        if (event.defaultPrevented) return;
        if (redo) forward();
        else back();
      }, 0);
    };
    const onMessage = (event: MessageEvent) => {
      if (boardOrigin === null || event.origin !== boardOrigin) return;
      const data = event.data as { type?: unknown; redo?: unknown } | null;
      if (!data || data.type !== 'tk:undo') return;
      if (data.redo === true) forward();
      else back();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('message', onMessage);
    };
  }, [enabled, boardOrigin, back, forward]);

  return { back, forward, busy };
};
