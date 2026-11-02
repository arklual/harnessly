// Машины. The list and a machine's card read `GET /api/spaces/{id}/machines`, what the hub serves today: real names,
// status and versions, no load or money. Team, access, restart and disable wait for `…/machines` of
// docs/hub/analytics.md, so here they refuse instead of pretending: PATCH would quietly ignore what it does not know yet.
import type { Machine } from '../../../lib/types';
import { OrgApiError } from '../errors';
import type {
  MachineDetail,
  MachineGroup,
  MachinesApi,
  MachinesList,
  MachinesSummary,
  OrgMachine,
} from '../machines';
import { http } from './http';

export interface MachinesCtx {
  org: string;
  /** The tenants of the scope: one, or all of the organization. */
  tenants: { id: string; slug: string; name: string }[];
  teams: { id: string; name: string }[];
  whole: boolean;
}

const DAY = 86_400_000;

const stateOf = (m: Machine, now: number): OrgMachine['state'] => {
  if (m.status !== 'online') return 'offline';
  const seen = m.lastSeenAt ? Date.parse(m.lastSeenAt) : now;
  return now - seen > 7 * DAY ? 'idle' : 'online';
};

export const orgMachineOf = (m: Machine, t: MachinesCtx['tenants'][number], now: number): OrgMachine => {
  const state = stateOf(m, now);
  return {
    id: m.id,
    name: m.name,
    ownerName: null,
    purpose: null,
    kind: 'shared',
    tenantId: t.id,
    tenantSlug: t.slug,
    tenantName: t.name,
    teamId: null,
    teamName: null,
    state,
    since: state === 'online' ? null : m.lastSeenAt,
    disabledBy: null,
    disabledAt: null,
    busy: null,
    chats: null,
    cpu: null,
    ram: null,
    disk: null,
    hw: { cores: 0, ramGb: 0, diskGb: 0, note: `${m.os}/${m.arch}` },
    cloud: false,
    runnerVersion: m.agentVersion,
    runnerOutdated: false,
    weekCostUsd: null,
    monthPriceRub: null,
    canManage: false,
    canAdmin: false,
    needs: null,
  };
};

export const buildMachinesList = (ctx: MachinesCtx, byTenant: Machine[][], now: number): MachinesList => {
  const groups: MachineGroup[] = ctx.tenants.map((t, i) => {
    const machines = (byTenant[i] ?? []).map((m) => orgMachineOf(m, t, now));
    const count = (s: OrgMachine['state']) => machines.filter((m) => m.state === s).length;
    return {
      key: t.id,
      name: t.name,
      sub: '',
      tenantSlug: ctx.whole ? t.slug : null,
      total: machines.length,
      offline: count('offline'),
      idle: count('idle'),
      online: count('online'),
      weekCostUsd: null,
      machines: [...machines].sort((a, b) => Number(a.state === 'online') - Number(b.state === 'online')),
    };
  });
  const sum = (f: (g: MachineGroup) => number) => groups.reduce((n, g) => n + f(g), 0);
  const summary: MachinesSummary = {
    total: sum((g) => g.total),
    online: sum((g) => g.online),
    idleWeek: sum((g) => g.idle),
    offline: sum((g) => g.offline),
    chatsNow: 0,
    chatsToday: 0,
    cpuMean: null,
    hottest: null,
    diskHot: null,
    outdatedRunners: 0,
    tenantsOffline: groups.filter((g) => g.offline > 0).length,
    onlineSeries: [],
    chatsSeries: [],
    loadSeries: [],
  };
  return {
    summary,
    groups,
    tenants: ctx.whole ? ctx.tenants.map((t) => ({ slug: t.slug, name: t.name })) : [],
    mlCoreUrl: null,
  };
};

const notYet = () => Promise.reject(new OrgApiError('not_ready', 'machine actions are not served yet'));

export const liveMachines = (ctx: () => MachinesCtx): MachinesApi => ({
  machinesList: async () => {
    const c = ctx();
    const lists = await Promise.all(
      c.tenants.map((t) =>
        http.get<{ machines: Machine[] }>(`/api/spaces/${t.id}/machines`).then((r) => r.machines),
      ),
    );
    return buildMachinesList(c, lists, Date.now());
  },
  machineDetail: async (id): Promise<MachineDetail> => {
    const c = ctx();
    const { machine } = await http.get<{ machine: Machine }>(`/api/machines/${id}`);
    const tenant = c.tenants.find((t) => t.id === machine.spaceId);
    if (!tenant) throw new OrgApiError('not_found', 'machine not in this scope');
    return {
      machine: orgMachineOf(machine, tenant, Date.now()),
      series: { cpu: [], ram: [], disk: [] },
      plan: null,
      access: { mode: 'tenant', people: [] },
      candidates: [],
      teamLabel: null,
      audience: { team: null, tenant: 0 },
    };
  },
  resizeMachine: notYet,
  restartMachine: notYet,
  cancelRestart: notYet,
  disableMachine: notYet,
  enableMachine: notYet,
  setMachineAccess: notYet,
});
