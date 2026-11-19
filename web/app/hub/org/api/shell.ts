import type { AppsConsent, OrgLinks } from '../../../hub-api/orgs';
import type { ShellData } from '../types';

export interface ShellApi {
  /** The person, the organization, the tenants and the teams the shell draws the menu from. */
  shell(org: string, tenant: string): Promise<ShellData>;
  /** The organization's rule for apps on its machines (HRN-915). */
  appsConsent(org: string): Promise<AppsConsent>;
  /** Sets the rule; only the organization's admin may. Resolves with the rule the hub kept. */
  setAppsConsent(org: string, value: AppsConsent): Promise<AppsConsent>;
  /** Turns members' own machines on or off; only the organization's admin may. Resolves with what the hub kept. */
  setMemberMachines(org: string, on: boolean): Promise<boolean>;
  /** The organization's integrations for the chat's links (HRN-1426). */
  links(org: string): Promise<OrgLinks>;
  /** Replaces them (an empty object clears); only the organization's admin may. Resolves with what the hub kept. */
  setLinks(org: string, value: OrgLinks): Promise<OrgLinks>;
  /** Takes the viewer out of the organization: its tenants, teams and role; their machines there are revoked. */
  leaveOrg(org: string): Promise<void>;
}
