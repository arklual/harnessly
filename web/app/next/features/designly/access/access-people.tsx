// «Люди»: the owner, then everyone with a role of their own — the role from a menu, the term from the term picker
// («до 30.10» is the button itself), «Убрать» — and a field to add someone by name or address.
import { useState } from 'react';
import ChoiceMenu from '@/next/features/designly/access/choice-menu';
import { grantRoles, roleLabel } from '@/next/features/designly/access/labels';
import PersonField from '@/next/features/designly/access/person-field';
import { change, isManager, type ISectionProps } from '@/next/features/designly/access/section';
import TtlPicker from '@/next/features/designly/access/ttl-picker';
import {
  EMAIL,
  putPerson,
  removePerson,
  type IPerson,
  type TGrantRole,
  type TTtlValue,
} from '@/next/features/designly/access/api';
import { useLeavingList } from '@/next/ui/presence';
import { t } from '@/next/i18n';

const OUT_MS = 200;
const NONE: IPerson[] = [];

const AccessPeople = (props: ISectionProps) => {
  const { project, access, action } = props;
  const mayManage = isManager(access);
  const rows = useLeavingList(access.people ?? NONE, (p: IPerson) => p.email, OUT_MS);
  const [who, setWho] = useState('');
  const [role, setRole] = useState<TGrantRole>('view');
  const [ttl, setTtl] = useState<TTtlValue>(null);
  const [bad, setBad] = useState(false);
  const idle = action.busy === null;

  const add = () => {
    const email = who.trim().toLowerCase();
    if (!EMAIL.test(email)) {
      setBad(true);
      return;
    }
    setBad(false);
    change(props, 'add', async () => {
      const next = await putPerson(project, email, role, ttl);
      setWho('');
      return next;
    });
  };

  return (
    <section className="hx-acc-sec" data-section="people">
      <h3 className="hx-acc-sec__title">{t('next.access.people')}</h3>
      <ul className="hx-acc-rows">
        {(access.owner || access.ownerName) && (
          <li className="hx-acc-row">
            <span className="hx-acc-row__who">{access.ownerName || access.owner}</span>
            <span className="hx-acc-row__fixed">{roleLabel('owner')}</span>
          </li>
        )}
        {rows.map(({ item: person, leaving }) => {
          // Only a manager touches a manager.
          const fixed = person.role === 'manage' && !mayManage;
          return (
            <li key={person.email} className="hx-acc-row" data-leaving={leaving || undefined}>
              <span className="hx-acc-row__who">{person.email}</span>
              {fixed ? (
                <span className="hx-acc-row__fixed">{roleLabel(person.role)}</span>
              ) : (
                <>
                  <ChoiceMenu
                    label={t('next.access.roleOf', { who: person.email })}
                    value={person.role}
                    options={grantRoles(mayManage)}
                    disabled={!idle || leaving}
                    onChange={(next) =>
                      change(props, `role:${person.email}`, () =>
                        putPerson(project, person.email, next, person.expiresAt),
                      )
                    }
                  />
                  <TtlPicker
                    label={t('next.access.termOf', { who: person.email })}
                    value={person.expiresAt}
                    disabled={!idle || leaving}
                    onChange={(next) =>
                      change(props, `ttl:${person.email}`, () =>
                        putPerson(project, person.email, person.role, next),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="hx-btn"
                    data-variant="ghost"
                    data-size="sm"
                    disabled={!idle || leaving}
                    onClick={() =>
                      change(props, `rm:${person.email}`, () => removePerson(project, person.email))
                    }
                  >
                    {t('next.access.remove')}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="hx-acc-add"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <PersonField
          label={t('next.access.addPerson')}
          placeholder={t('next.access.addPlaceholder')}
          value={who}
          disabled={!idle}
          onChange={(next) => {
            setBad(false);
            setWho(next);
          }}
        />
        <ChoiceMenu
          label={t('next.access.role')}
          value={role}
          options={grantRoles(mayManage)}
          disabled={!idle}
          onChange={setRole}
        />
        <TtlPicker label={t('next.access.term')} value={ttl} disabled={!idle} onChange={setTtl} />
        <button
          type="submit"
          className="hx-btn"
          data-variant="primary"
          data-busy={action.busy === 'add'}
          disabled={!idle}
        >
          <span>{t('next.access.add')}</span>
          <span className="hx-gate__spin" aria-hidden="true" />
        </button>
      </form>
      {bad && (
        <p className="hx-create__err" role="alert">
          {t('next.access.needEmail')}
        </p>
      )}
    </section>
  );
};

export default AccessPeople;
