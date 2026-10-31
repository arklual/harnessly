// The contracts of docs/hub/{orgs,usage,analytics,limits}.md: every schema infers exactly its TS type (checked by tsc),
// and every mock fixture passes its schema (checked here).

import { describe, expect, it } from 'vitest';

import type * as O from './orgs';
import * as os from './orgs.schema';
import { assertType, type Equal, type Infer, type Schema } from './schema';

assertType<Equal<Infer<typeof os.org>, O.Org>>(true);
assertType<Equal<Infer<typeof os.tenant>, O.Tenant>>(true);
assertType<Equal<Infer<typeof os.team>, O.Team>>(true);
assertType<Equal<Infer<typeof os.grant>, O.Grant>>(true);
assertType<Equal<Infer<typeof os.capabilities>, O.Capabilities>>(true);
assertType<Equal<Infer<typeof os.me>, O.Me>>(true);
assertType<Equal<Infer<typeof os.orgView>, O.OrgView>>(true);
assertType<Equal<Infer<typeof os.orgList>, O.OrgList>>(true);
assertType<Equal<Infer<typeof os.member>, O.Member>>(true);
assertType<Equal<Infer<typeof os.auditEvent>, O.AuditEvent>>(true);
assertType<Equal<Infer<typeof os.auditPage>, O.AuditPage>>(true);

const fixtures = import.meta.glob<unknown>('./fixtures/**/*.json', { eager: true, import: 'default' });

// Which schema each fixture file is checked against, by its path under fixtures/.
const schemaOf: Record<string, Schema<unknown>> = {
  'orgs/list.json': os.orgList,
  'orgs/view-admin.json': os.orgView,
  'orgs/view-lead.json': os.orgView,
  'orgs/view-member.json': os.orgView,
  'orgs/members.json': os.members,
  'orgs/audit.json': os.auditPage,
};

describe('hub contract fixtures', () => {
  it('every fixture has a schema', () => {
    const files = Object.keys(fixtures).map((p) => p.replace('./fixtures/', ''));
    expect(files.filter((f) => !(f in schemaOf))).toEqual([]);
  });
  for (const [file, schema] of Object.entries(schemaOf)) {
    it(file, () => {
      const data = fixtures[`./fixtures/${file}`];
      expect(data, `${file} is missing`).toBeDefined();
      expect(schema.check(data, file)).toEqual([]);
    });
  }
});
