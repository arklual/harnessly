import { describe, expect, it } from 'vitest';
import type { Permission } from '@/next/protocol/v2';
import { permissionOption, permissionWhat, voicePermission } from './permission';

const perm = (over: Partial<Permission>): Permission =>
  ({
    id: 'p:1',
    kind: 'tool',
    tool: 'Bash',
    command: 'git push origin HEAD:main',
    options: [
      { id: 'a', label: 'Yes', scope: 'once' },
      { id: 'd', label: 'No', scope: 'deny' },
    ],
    state: { k: 'open' },
    ...over,
  }) as Permission;

describe('voice permission', () => {
  it('takes a tool permission with yes and no, not a plan', () => {
    expect(voicePermission([perm({ kind: 'plan' })])).toBeNull();
    expect(voicePermission([perm({ options: [{ id: 'a', label: 'Yes', scope: 'once' }] })])).toBeNull();
    expect(voicePermission([perm({})])?.id).toBe('p:1');
  });

  it('says the command, short', () => {
    expect(permissionWhat(perm({}))).toBe('git push origin HEAD:main');
    expect(permissionWhat(perm({ command: null }))).toBe('Bash');
    expect(permissionWhat(perm({ command: 'x'.repeat(200) })).length).toBe(80);
  });

  it('picks once for yes and deny for no', () => {
    expect(permissionOption(perm({}), true)).toBe('a');
    expect(permissionOption(perm({}), false)).toBe('d');
  });
});
