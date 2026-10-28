// The programs of a machine a hub carries (the runtime's GET <platform>/update, `machine`): whether they are the hub's,
// and the way to update them — by themselves (`auto`), or by the command of the hub's installer (`manual`).
import { getPage, sendPage } from '@/next/core/net/http';
import { platformPath, runtimePath } from '@/next/core/net/machine';
import type { MachineId } from '@/next/protocol/v2';

const TIMEOUT_MS = 10_000;
/** An update downloads two programs; the runtime answers when they are in place. */
const APPLY_TIMEOUT_MS = 10 * 60_000;

export interface IMachineUpdate {
  mode: 'auto' | 'manual';
  checked: boolean;
  upToDate: boolean;
  applying: boolean;
  error: string | null;
  command: string;
}

export const readMachineUpdate = (v: unknown): IMachineUpdate | null => {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if ((o.mode !== 'auto' && o.mode !== 'manual') || typeof o.command !== 'string') return null;
  return {
    mode: o.mode,
    checked: o.checked === true,
    upToDate: o.upToDate === true,
    applying: o.applying === true,
    error: typeof o.error === 'string' && o.error !== '' ? o.error : null,
    command: o.command,
  };
};

/** The `machine` of the update answer; null on a runtime that is not a hub's. */
const readAnswer = (v: unknown): IMachineUpdate | null =>
  typeof v === 'object' && v !== null ? readMachineUpdate((v as Record<string, unknown>).machine) : null;

export const loadMachineUpdate = async (machine: MachineId): Promise<IMachineUpdate | null> => {
  const page = await getPage(runtimePath(platformPath('/update'), machine), readAnswer, TIMEOUT_MS);
  return 'ok' in page ? page.value : null;
};

/** Checks now and, when the hub has newer programs, puts them in place; the runtime restarts right after. */
export const applyMachineUpdate = async (machine: MachineId): Promise<IMachineUpdate | null> => {
  const page = await sendPage(
    'POST',
    runtimePath(platformPath('/update/apply'), machine),
    readMachineUpdate,
    APPLY_TIMEOUT_MS,
  );
  return 'ok' in page ? page.value : null;
};
