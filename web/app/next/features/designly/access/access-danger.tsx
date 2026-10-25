// «Опасное»: only the owner revokes everything or hands the project over, and each asks again before it does. The
// switch for editors who may share is the owner's too.
import { useState } from 'react';
import PersonField from '@/next/features/designly/access/person-field';
import { change, type ISectionProps } from '@/next/features/designly/access/section';
import { EMAIL, revokeAll, setEditorsCanShare, transferOwner } from '@/next/features/designly/access/api';
import Switch from '@/next/ui/switch';
import { t } from '@/next/i18n';

const ASK = { none: 'none', revoke: 'revoke', transfer: 'transfer' } as const;
type TAsk = (typeof ASK)[keyof typeof ASK];

const AccessDanger = (props: ISectionProps) => {
  const { project, access, action } = props;
  const [ask, setAsk] = useState<TAsk>(ASK.none);
  const [heir, setHeir] = useState('');
  const idle = action.busy === null;

  const confirm = (key: string, call: () => Promise<typeof access>) =>
    void action.run(key, async () => {
      props.onNext(await call());
      setAsk(ASK.none);
      setHeir('');
    });

  return (
    <section className="hx-acc-sec" data-section="danger">
      <h3 className="hx-acc-sec__title">{t('next.access.danger')}</h3>
      <div className="hx-acc-line">
        <span>{t('next.access.editorsShare')}</span>
        <Switch
          label={t('next.access.editorsShare')}
          checked={access.editorsCanShare}
          disabled={!idle}
          onChange={(value) => change(props, 'share', () => setEditorsCanShare(project, value))}
        />
      </div>
      <div className="hx-acc-line">
        <span>{t('next.access.revokeAll')}</span>
        {ask === ASK.revoke ? (
          <span className="hx-acc-sure">
            <button
              type="button"
              className="hx-btn"
              data-variant="danger"
              data-size="sm"
              disabled={!idle}
              onClick={() => confirm('revokeAll', () => revokeAll(project))}
            >
              {t('next.access.sure')}
            </button>
            <button
              type="button"
              className="hx-btn"
              data-variant="ghost"
              data-size="sm"
              onClick={() => setAsk(ASK.none)}
            >
              {t('next.rowMenu.cancel')}
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="hx-btn"
            data-variant="danger"
            data-size="sm"
            disabled={!idle}
            onClick={() => setAsk(ASK.revoke)}
          >
            {t('next.access.revokeAllDo')}
          </button>
        )}
      </div>
      <div className="hx-acc-line hx-acc-line--wrap">
        <span>{t('next.access.transfer')}</span>
        {ask === ASK.transfer ? (
          <span className="hx-acc-sure">
            <PersonField
              label={t('next.access.heir')}
              placeholder={t('next.access.addPlaceholder')}
              value={heir}
              disabled={!idle}
              onChange={setHeir}
            />
            <button
              type="button"
              className="hx-btn"
              data-variant="danger"
              data-size="sm"
              disabled={!idle || !EMAIL.test(heir.trim())}
              onClick={() => confirm('transfer', () => transferOwner(project, heir.trim().toLowerCase()))}
            >
              {t('next.access.sure')}
            </button>
            <button
              type="button"
              className="hx-btn"
              data-variant="ghost"
              data-size="sm"
              onClick={() => setAsk(ASK.none)}
            >
              {t('next.rowMenu.cancel')}
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="hx-btn"
            data-variant="danger"
            data-size="sm"
            disabled={!idle}
            onClick={() => setAsk(ASK.transfer)}
          >
            {t('next.access.transferDo')}
          </button>
        )}
      </div>
    </section>
  );
};

export default AccessDanger;
