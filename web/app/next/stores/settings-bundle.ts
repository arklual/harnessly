// Hub-first cached settings bundle per machine (HRN-1874):
// Fetches GET /api/v2/settings/bundle?machine=<id> in one round-trip, mirrors parsed slices
// into memory + IndexedDB (keptRead), and lets every Settings hook initialize synchronously
// with zero skeletons and zero sidebar pop-in. Writes patch the bundle immediately so navigating
// between Settings tabs stays instant.
import { useEffect, useSyncExternalStore } from 'react';
import { loadRuntimeSettings } from '@/next/features/settings/api';
import { machineApi } from '@/next/core/net/machine';
import type { IDesignEngine } from '@/next/features/designly/api';
import { readExtRegistry, type IExtRegistry } from '@/next/features/settings/ext-providers-api';
import { readChecks, type IMachineCheck } from '@/next/features/settings/machine-checks';
import { isRefused } from '@/next/features/settings/platform-answer';
import { readSmartView, type ISmartView } from '@/next/features/settings/smart-api';
import { readUpdateAnswer, type TUpdateInfo } from '@/next/features/update/machine-update';
import {
  parsePage,
  type AgentSettings,
  type MachineId,
  type Provider,
  type RuntimeSettings,
} from '@/next/protocol/v2';
import {
  keepRead,
  keptRead,
  onReadsRestored,
  onReadsForgotten,
  readGeneration,
} from '@/next/stores/kept-reads';

export interface ISettingsBundle {
  machineId: MachineId;
  updatedAt: number;
  agents: Partial<Record<Provider, AgentSettings>>;
  runtimeSettings: RuntimeSettings | null;
  extProviders: IExtRegistry | null;
  smart: ISmartView | null;
  checks: readonly IMachineCheck[] | null;
  update: TUpdateInfo | null;
  designEngine: IDesignEngine | null;
}

const EMPTY = (machineId: MachineId): ISettingsBundle => ({
  machineId,
  updatedAt: 0,
  agents: {},
  runtimeSettings: null,
  extProviders: null,
  smart: null,
  checks: null,
  update: null,
  designEngine: null,
});

const STALE_MS = 20_000;
const keyOf = (machine: MachineId) => `settings-bundle:${machine}`;

const bundles = new Map<MachineId, ISettingsBundle>();
const fetchedAt = new Map<MachineId, number>();
const inflight = new Map<MachineId, Promise<ISettingsBundle | null>>();
const listeners = new Set<() => void>();

const emit = () => {
  for (const l of [...listeners]) l();
};

const safeTry = <T>(fn: () => T): T | null => {
  try {
    return fn();
  } catch {
    return null;
  }
};

const readDesignEngine = (v: unknown): IDesignEngine | null => {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o.source !== 'own' && o.source !== 'vendor' && o.source !== 'file') return null;
  return {
    source: o.source,
    release: typeof o.release === 'string' ? o.release : null,
    chrome: o.chrome === true,
    ffmpeg: o.ffmpeg === true,
    fetch: typeof o.fetch === 'string' ? o.fetch : '',
  };
};

export function parseSettingsBundle(machineId: MachineId, raw: unknown): ISettingsBundle | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const out = EMPTY(machineId);
  if (typeof o.updatedAt === 'number') out.updatedAt = o.updatedAt;

  if (typeof o.agents === 'object' && o.agents !== null) {
    const rawAgents = o.agents as Record<string, unknown>;
    for (const p of ['claude', 'codex', 'antigravity'] as const) {
      if (rawAgents[p] !== undefined && rawAgents[p] !== null) {
        const parsed = safeTry(() => parsePage.agentSettings(rawAgents[p]));
        if (parsed) out.agents[p] = parsed;
      }
    }
  }
  if (o.runtimeSettings !== undefined && o.runtimeSettings !== null) {
    out.runtimeSettings = safeTry(() => parsePage.runtimeSettings(o.runtimeSettings));
  }
  if (o.extProviders !== undefined && o.extProviders !== null) {
    const parsed = safeTry(() => readExtRegistry(o.extProviders));
    if (parsed && !isRefused(parsed)) out.extProviders = parsed;
  }
  if (o.smart !== undefined && o.smart !== null) {
    const parsed = safeTry(() => readSmartView(o.smart));
    if (parsed && !isRefused(parsed)) out.smart = parsed;
  }
  if (o.checks !== undefined && o.checks !== null) {
    out.checks = readChecks(o.checks);
  }
  if (o.update !== undefined && o.update !== null) {
    out.update = readUpdateAnswer(o.update);
  }
  if (o.designEngine !== undefined && o.designEngine !== null) {
    out.designEngine = readDesignEngine(o.designEngine);
  }
  return out;
}

const isKeptBundle = (v: unknown): v is ISettingsBundle =>
  typeof v === 'object' && v !== null && typeof (v as ISettingsBundle).machineId === 'string';

const mergeBundle = (prev: ISettingsBundle | undefined, next: ISettingsBundle): ISettingsBundle => {
  if (!prev) return next;
  return {
    machineId: next.machineId,
    updatedAt: Math.max(prev.updatedAt, next.updatedAt),
    agents: { ...prev.agents, ...next.agents },
    runtimeSettings: next.runtimeSettings
      ? {
          ...next.runtimeSettings,
          nextPrompt: next.runtimeSettings.nextPrompt ?? prev.runtimeSettings?.nextPrompt,
        }
      : prev.runtimeSettings,
    extProviders: next.extProviders ?? prev.extProviders,
    smart: next.smart ?? prev.smart,
    checks: next.checks ?? prev.checks,
    update: next.update ?? prev.update,
    designEngine: next.designEngine ?? prev.designEngine,
  };
};

/** Synchronous snapshot for a machine (memory first, then IndexedDB keptRead); null if never cached. */
export function getSettingsBundle(machine: MachineId): ISettingsBundle | null {
  const mem = bundles.get(machine);
  if (mem) return mem;
  const restored = keptRead<unknown>(keyOf(machine));
  if (isKeptBundle(restored)) {
    bundles.set(machine, restored);
    return restored;
  }
  return null;
}

function storeBundle(machine: MachineId, next: ISettingsBundle): void {
  bundles.set(machine, next);
  keepRead(keyOf(machine), next);
  emit();
}

function updateBundle(machine: MachineId, mutate: (cur: ISettingsBundle) => ISettingsBundle): void {
  const cur = getSettingsBundle(machine) ?? EMPTY(machine);
  const next = mutate(cur);
  next.updatedAt = Date.now();
  storeBundle(machine, next);
}

export const patchBundleAgent = (machine: MachineId, provider: Provider, value: AgentSettings): void =>
  updateBundle(machine, (cur) => ({ ...cur, agents: { ...cur.agents, [provider]: value } }));

export const patchBundleExtProviders = (machine: MachineId, value: IExtRegistry): void =>
  updateBundle(machine, (cur) => ({ ...cur, extProviders: value }));

export const patchBundleRuntime = (machine: MachineId, value: RuntimeSettings): void =>
  updateBundle(machine, (cur) => ({ ...cur, runtimeSettings: value }));

export const patchBundleSmart = (machine: MachineId, value: ISmartView): void =>
  updateBundle(machine, (cur) => ({ ...cur, smart: value }));

export const patchBundleChecks = (machine: MachineId, value: readonly IMachineCheck[]): void =>
  updateBundle(machine, (cur) => ({ ...cur, checks: value }));

export const patchBundleUpdate = (machine: MachineId, value: TUpdateInfo): void =>
  updateBundle(machine, (cur) => ({ ...cur, update: value }));

export const patchBundleDesign = (machine: MachineId, value: IDesignEngine): void =>
  updateBundle(machine, (cur) => ({ ...cur, designEngine: value }));

/** Fetches GET /api/v2/settings/bundle?machine=<id> once and merges into memory + IndexedDB. */
export function prefetchSettingsBundle(
  machine: MachineId,
  opts: { force?: boolean; refresh?: boolean } = {},
): Promise<ISettingsBundle | null> {
  if (!machine) return Promise.resolve(null);
  const existing = inflight.get(machine);
  if (existing && !opts.refresh) return existing;
  const last = fetchedAt.get(machine) ?? 0;
  if (!opts.force && !opts.refresh && Date.now() - last < STALE_MS && getSettingsBundle(machine)) {
    return Promise.resolve(getSettingsBundle(machine));
  }

  const path = opts.refresh ? '/settings/bundle?refresh=1' : '/settings/bundle';
  const version = readGeneration();
  const req: Promise<ISettingsBundle | null> = fetch(machineApi(machine).http(path), {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const body: unknown = await res.json().catch(() => null);
      const parsed = parseSettingsBundle(machine, body);
      if (!parsed || version !== readGeneration() || inflight.get(machine) !== req) return null;
      fetchedAt.set(machine, Date.now());
      const merged = mergeBundle(getSettingsBundle(machine) ?? undefined, parsed);
      storeBundle(machine, merged);
      return merged;
    })
    .catch(() => null)
    .finally(() => {
      if (inflight.get(machine) === req) inflight.delete(machine);
    });

  inflight.set(machine, req);
  return req;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

onReadsRestored(() => emit());

/** Subscribes to a machine's hub-cached Settings bundle and triggers a background refresh when stale. */
export function useSettingsBundle(machine: MachineId | null): ISettingsBundle | null {
  const snap = useSyncExternalStore(
    subscribe,
    () => (machine ? getSettingsBundle(machine) : null),
    () => null,
  );
  useEffect(() => {
    if (machine) void prefetchSettingsBundle(machine);
  }, [machine]);
  return snap;
}

// Only the mode is needed in a composer. Avoid fetching the entire settings
// bundle (including machine diagnostics), and ask with the nextprompt cap even
// on hubs whose cached bundle predates it. A concurrent settings save wins.
const readingMode = new Set<MachineId>();

export function usePromptMode(machine: MachineId | null, needed = true) {
  const mode = useSyncExternalStore(
    subscribe,
    () => (machine ? getSettingsBundle(machine)?.runtimeSettings?.nextPrompt : undefined),
    () => undefined,
  );
  useEffect(() => {
    if (!machine || !needed || mode || readingMode.has(machine)) return;
    const version = readGeneration();
    readingMode.add(machine);
    void loadRuntimeSettings(machine)
      .then((res) => {
        if (
          version === readGeneration() &&
          'ok' in res &&
          res.value.nextPrompt &&
          !getSettingsBundle(machine)?.runtimeSettings?.nextPrompt
        )
          patchBundleRuntime(machine, res.value);
      })
      .finally(() => {
        if (version === readGeneration()) readingMode.delete(machine);
      });
  }, [machine, needed, mode]);
  return mode;
}

function resetSettingsBundles(): void {
  readingMode.clear();
  bundles.clear();
  fetchedAt.clear();
  inflight.clear();
}

onReadsForgotten(() => {
  resetSettingsBundles();
  emit();
});
export const resetSettingsBundlesForTest = resetSettingsBundles;
