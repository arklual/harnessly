// The live calls under /api/orgs/{org} (docs/hub/api.md). Until HRN-531.9 each handle answers `not_ready`, so a screen
// in live mode shows the error instead of quietly showing mock numbers.
import type { OrgApi } from './index';
import { OrgApiError } from './errors';

const notReady = () => Promise.reject(new OrgApiError('not_ready', 'live handle is not wired yet'));

export const liveOrgApi = (): OrgApi => ({
  shell: notReady,
  looseSpaces: notReady,
  createOrg: notReady,
  overview: notReady,
  myOverview: notReady,
  requestMoreLimit: notReady,
  analyticsFrame: notReady,
  analytics: notReady,
  analyticsChart: notReady,
  machinesList: notReady,
  machineDetail: notReady,
  resizeMachine: notReady,
  restartMachine: notReady,
  cancelRestart: notReady,
  disableMachine: notReady,
  enableMachine: notReady,
  setMachineAccess: notReady,
  teamsView: notReady,
  setLimit: notReady,
  setRuleAmount: notReady,
  setRole: notReady,
  moveToTeam: notReady,
  removeFromTenant: notReady,
  createTeam: notReady,
  teamsAudit: notReady,
});
