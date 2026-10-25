// The requests of the «Модели» page: the presets of the extra vendors with what the machine has of their keys
// (GET /api/v2/providers), the key itself (PUT and DELETE /api/v2/providers/<preset>/key) and the check of the
// connection (POST /api/v2/providers/<preset>/test). A key goes out in the body of the PUT and is never read back: the
// answers carry only «configured» and the last digits.
import { getPage, sendBody, sendPage } from '@/next/core/net/http';
import { machineApi } from '@/next/core/net/machine';
import {
  PRESETS_OF,
  TEST_FAILURES,
  VENDORS,
  vendorOf,
  type IPresetState,
  type PresetId,
  type TestFailure,
  type TestState,
} from '@/next/features/providers/model';
import type { MachineId } from '@/next/protocol/v2';

const PROVIDERS_TIMEOUT_MS = 10_000;
/** The vendor is asked over the internet by the machine: the check is given longer than a settings write. */
const TEST_TIMEOUT_MS = 30_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const PRESET_IDS: readonly string[] = VENDORS.flatMap((vendor) => PRESETS_OF[vendor]);
const isPreset = (v: unknown): v is PresetId => typeof v === 'string' && PRESET_IDS.includes(v);

const readPreset = (v: unknown): IPresetState => {
  if (!isRecord(v) || !isPreset(v.id) || typeof v.configured !== 'boolean')
    throw new Error('providers: bad preset');
  const tail = typeof v.tail === 'string' ? v.tail : null;
  return { id: v.id, vendor: vendorOf(v.id), configured: v.configured, tail: v.configured ? tail : null };
};

const readList = (v: unknown): IPresetState[] => {
  const list = isRecord(v) ? v.presets : v;
  if (!Array.isArray(list)) throw new Error('providers: bad list');
  // A preset this page does not know yet is the runtime's news, not an error.
  return list.filter((item) => isRecord(item) && isPreset(item.id)).map(readPreset);
};

const readKey = (v: unknown): { configured: boolean; tail: string | null } => {
  if (!isRecord(v) || typeof v.configured !== 'boolean') throw new Error('providers: bad key answer');
  return { configured: v.configured, tail: typeof v.tail === 'string' ? v.tail : null };
};

const readTest = (v: unknown): TestState => {
  if (!isRecord(v) || typeof v.ok !== 'boolean') throw new Error('providers: bad test answer');
  if (v.ok) return { k: 'ok' };
  const reason = TEST_FAILURES.find((r): r is TestFailure => r === v.reason) ?? 'rejected';
  return {
    k: 'failed',
    reason,
    message: typeof v.message === 'string' && v.message !== '' ? v.message : null,
  };
};

export const loadProviders = (machine: MachineId) =>
  getPage(machineApi(machine).http('/providers'), readList, PROVIDERS_TIMEOUT_MS);

export const putProviderKey = (machine: MachineId, preset: PresetId, key: string) =>
  sendBody(
    'PUT',
    machineApi(machine).http(`/providers/${preset}/key`),
    { key },
    readKey,
    PROVIDERS_TIMEOUT_MS,
  );

export const deleteProviderKey = (machine: MachineId, preset: PresetId) =>
  sendPage('DELETE', machineApi(machine).http(`/providers/${preset}/key`), () => null, PROVIDERS_TIMEOUT_MS);

export const testProvider = (machine: MachineId, preset: PresetId) =>
  sendPage('POST', machineApi(machine).http(`/providers/${preset}/test`), readTest, TEST_TIMEOUT_MS);
