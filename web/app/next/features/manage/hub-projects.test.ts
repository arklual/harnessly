import { describe, expect, it } from 'vitest';
import { withHubProjects, type IHubProject } from './hub-projects';

const row = (id: string, asleep: boolean, name = id): IHubProject => ({
  id,
  name,
  machineId: 'm',
  machineName: 'M',
  asleep,
  label: asleep ? 'машина спит' : undefined,
});

describe('withHubProjects', () => {
  it('adds a project of a sleeping machine named with that machine', () => {
    const got = withHubProjects([{ id: 'a', name: 'a' }], [row('b', true)]);
    expect(got.map((p) => p.name)).toEqual(['a', 'b · M спит']);
    expect(got[1]?.asleep).toBe(true);
  });
  it('does not repeat a project this machine has under the same name', () => {
    const own = [{ id: 'a', name: 'PROD' }];
    expect(withHubProjects(own, [row('x', true, 'PROD'), row('y', true, 'prod ')])).toBe(own);
  });
  it('shows one row for a name two sleeping machines share', () => {
    const got = withHubProjects([], [row('x', true, 'CU AI'), row('y', true, 'CU AI')]);
    expect(got.map((p) => p.id)).toEqual(['x']);
  });
  it('keeps what the page has and leaves out the machines that are on', () => {
    const own = [{ id: 'a', name: 'a' }];
    expect(withHubProjects(own, [row('a', true), row('c', false)])).toBe(own);
  });
  it("is the page's own list without the registry", () => {
    const own = [{ id: 'a', name: 'a' }];
    expect(withHubProjects(own, [])).toBe(own);
  });
});
