// Connectors in Settings → Connections (internal/connectors, docs/connectors.md): the person's mail, calendars, chat
// bots, folders, feeds and webhooks. Above, what is connected: a row each, its name above everything, what it is and
// whose account under it, and words only when something is wrong. Below, the catalog: a card per connector grouped by
// kind; a card opens its form, drawn from the fields the connector describes, and the machine checks the values
// against the service before anything is kept.
import { useId, useState, type ReactNode } from 'react';
import {
  CONNECTION_STATE,
  CONNECTOR_KINDS,
  FIELD_TYPE,
  type IConnectorConn,
  type IConnectorField,
  type IConnectorInput,
  type IConnectorSpec,
  type TConnectorKind,
} from '@/next/features/connectors/api';
import { FormError, Group, SetButton } from '@/next/features/settings/rows';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import LoadFailed from '@/next/ui/load-failed';
import { useLeavingList } from '@/next/ui/presence';
import { Delayed, Skeleton } from '@/next/ui/skeleton';
import '@/next/styles/connections.css';
import '@/next/styles/connectors.css';

/** A removed row folds for as long as .hx-reveal's transition. */
const LEAVE_MS = 280;
/** «Works» after «Check» stays this long. */
const CHECKED_MS = 2500;
const NO_CONNS: readonly IConnectorConn[] = [];

/** Every action resolves null when the machine took it, else the words of why not. */
type TDone = Promise<string | null>;

const KIND_ICON: Record<TConnectorKind, string> = {
  mail: 'mail',
  calendar: 'calendar',
  chat: 'message-square',
  files: 'folder',
  feed: 'rss',
  webhook: 'link',
};

export interface IConnectorsSectionProps {
  /** null while the list is on its way. */
  catalog: readonly IConnectorSpec[] | null;
  connections: readonly IConnectorConn[] | null;
  failed?: { reason: string; onRetry: () => void | Promise<unknown> } | null;
  onConnect: (input: IConnectorInput) => TDone;
  onCheck: (id: string) => TDone;
  onRemove: (id: string) => TDone;
}

const Reveal = ({ open, children }: { open: boolean; children: ReactNode }) => (
  <div className="hx-reveal" data-open={open}>
    <div className="hx-reveal__in" inert={!open || undefined}>
      {children}
    </div>
  </div>
);

const KindGlyph = ({ kind }: { kind: TConnectorKind }) => (
  <span className="hx-cx-glyph" aria-hidden="true">
    <Icon name={KIND_ICON[kind]} size="sm" />
  </span>
);

interface IRowProps {
  conn: IConnectorConn;
  title: string;
  leaving: boolean;
  onCheck: (id: string) => TDone;
  onRemove: (id: string) => TDone;
}

const ConnectorRow = ({ conn, title, leaving, onCheck, onRemove }: IRowProps) => {
  const [busy, setBusy] = useState<'check' | 'remove' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  const check = async () => {
    setBusy('check');
    setError(null);
    const refused = await onCheck(conn.id);
    setBusy(null);
    setError(refused);
    if (refused === null) {
      setChecked(true);
      window.setTimeout(() => setChecked(false), CHECKED_MS);
    }
  };
  const remove = async () => {
    setBusy('remove');
    setError(null);
    const refused = await onRemove(conn.id);
    setBusy(null);
    setError(refused);
  };

  const sub = conn.account !== '' && conn.account !== conn.name ? `${title} · ${conn.account}` : title;
  const problem = conn.state === CONNECTION_STATE.error ? conn.error || t('next.connectors.failed') : null;
  return (
    <div className="hx-reveal hx-conn-wrap" data-open={!leaving}>
      <div className="hx-reveal__in">
        <div className="hx-conn-row" aria-busy={busy !== null || undefined}>
          <div className="hx-conn-row__head">
            <KindGlyph kind={conn.kind} />
            <span className="hx-conn-row__text">
              <span className="hx-conn-row__name">{conn.name}</span>
              <span className="hx-conn-row__sub">{sub}</span>
              {problem !== null && !checked && (
                <span className="hx-conn-row__state">
                  <Icon name="triangle-alert" size="sm" />
                  {problem}
                </span>
              )}
              {conn.next !== null && problem === null && (
                <span className="hx-cx-row__next">
                  {conn.next.text}
                  {conn.next.url !== '' && (
                    <a className="hx-cx-row__link" href={conn.next.url} target="_blank" rel="noreferrer">
                      {t('next.connectors.openLink')}
                      <Icon name="external-link" size="sm" />
                    </a>
                  )}
                </span>
              )}
              {checked && problem === null && conn.next === null && (
                <span className="hx-conn-row__ok">
                  <Icon name="check" size="sm" />
                  {t('next.connectors.works')}
                </span>
              )}
            </span>
            <span className="hx-cx-row__acts">
              <SetButton
                tone="ghost"
                busy={busy === 'check'}
                disabled={busy !== null || leaving}
                onClick={() => void check()}
              >
                {t('next.connectors.check')}
              </SetButton>
              <SetButton tone="ghost" disabled={busy !== null || leaving} onClick={() => setConfirm(true)}>
                {t('next.connectors.disconnect')}
              </SetButton>
            </span>
          </div>
          <Reveal open={confirm && !leaving}>
            <div className="hx-conn-row__panel">
              <p className="hx-conn-row__confirm">
                {t('next.connectors.disconnectSure', { name: conn.name })}
              </p>
              <div className="hx-conn-row__buttons">
                <SetButton tone="danger" busy={busy === 'remove'} onClick={() => void remove()}>
                  {t('next.connectors.disconnect')}
                </SetButton>
                <SetButton tone="ghost" disabled={busy === 'remove'} onClick={() => setConfirm(false)}>
                  {t('next.connectors.cancel')}
                </SetButton>
              </div>
            </div>
          </Reveal>
          <Reveal open={error !== null && !leaving}>
            <div className="hx-conn-row__err">
              <FormError>{error ?? ''}</FormError>
            </div>
          </Reveal>
        </div>
      </div>
    </div>
  );
};

/** One field of a connector's form, by its type; a choice is a row of buttons, not a native select. */
const FieldInput = ({
  field,
  value,
  disabled,
  onChange,
}: {
  field: IConnectorField;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) => {
  const id = useId();
  const label = field.optional ? t('next.connectors.optional', { label: field.label }) : field.label;
  if (field.type === FIELD_TYPE.choice)
    return (
      <div className="hx-cx-field">
        <span className="hx-conn-form__label" id={id}>
          {label}
        </span>
        <div className="hx-cx-choices" role="radiogroup" aria-labelledby={id}>
          {field.choices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              role="radio"
              aria-checked={value === choice.value}
              className="hx-cx-choice"
              data-on={value === choice.value || undefined}
              disabled={disabled}
              onClick={() => onChange(choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
        {field.hint !== '' && <span className="hx-cx-hint">{field.hint}</span>}
      </div>
    );
  const inputType: Partial<Record<string, string>> = {
    [FIELD_TYPE.password]: 'password',
    [FIELD_TYPE.email]: 'email',
    [FIELD_TYPE.url]: 'url',
    [FIELD_TYPE.number]: 'text',
  };
  return (
    <div className="hx-cx-field">
      <label className="hx-conn-form__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="hx-set__input"
        type={inputType[field.type] ?? 'text'}
        inputMode={field.type === FIELD_TYPE.number ? 'numeric' : undefined}
        placeholder={field.placeholder || field.defaultValue}
        value={value}
        autoComplete={field.secret ? 'new-password' : 'off'}
        spellCheck={false}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {field.hint !== '' && <span className="hx-cx-hint">{field.hint}</span>}
    </div>
  );
};

interface IFormProps {
  spec: IConnectorSpec;
  open: boolean;
  onConnect: (input: IConnectorInput) => TDone;
  onClose: () => void;
}

const ConnectorForm = ({ spec, open, onConnect, onClose }: IFormProps) => {
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = spec.fields.some(
    (f) => !f.optional && f.defaultValue === '' && (values[f.id] ?? '').trim() === '',
  );

  const submit = async () => {
    if (busy || missing) return;
    setBusy(true);
    setError(null);
    const refused = await onConnect({ connector: spec.id, name: '', values });
    setBusy(false);
    if (refused !== null) {
      setError(refused);
      return;
    }
    setValues({});
    onClose();
  };

  return (
    <Reveal open={open}>
      <form
        className="hx-cx-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {spec.summary !== '' && <p className="hx-cx-hint">{spec.summary}</p>}
        {spec.fields.map((field) => (
          <FieldInput
            key={field.id}
            field={field}
            value={values[field.id] ?? ''}
            disabled={busy}
            onChange={(value) => {
              setValues((cur) => ({ ...cur, [field.id]: value }));
              setError(null);
            }}
          />
        ))}
        <Reveal open={error !== null}>
          <FormError>{error ?? ''}</FormError>
        </Reveal>
        <div className="hx-conn-row__buttons">
          <SetButton tone="primary" busy={busy} disabled={missing} onClick={() => void submit()}>
            {t('next.connectors.connect')}
          </SetButton>
          <SetButton tone="ghost" disabled={busy} onClick={onClose}>
            {t('next.connectors.cancel')}
          </SetButton>
        </div>
      </form>
    </Reveal>
  );
};

const RowsSkeleton = () => (
  <Delayed>
    <div className="hx-conn-sk">
      <Skeleton className="hx-conn-sk__row" />
      <Skeleton className="hx-conn-sk__row" />
    </div>
  </Delayed>
);

const ConnectorsSection = ({
  catalog,
  connections,
  failed = null,
  onConnect,
  onCheck,
  onRemove,
}: IConnectorsSectionProps) => {
  const [opened, setOpened] = useState<string | null>(null);
  const rows = useLeavingList(connections ?? NO_CONNS, (conn) => conn.id, LEAVE_MS);
  if (catalog === null || connections === null)
    return (
      <Group title={t('next.connectors.title')}>
        {failed === null && <RowsSkeleton />}
        {failed !== null && (
          <LoadFailed title={t('next.load.failed')} reason={failed.reason} onRetry={failed.onRetry} />
        )}
      </Group>
    );
  const titleOf = (id: string) => catalog.find((spec) => spec.id === id)?.title ?? id;
  const kinds = CONNECTOR_KINDS.filter((kind) => catalog.some((spec) => spec.kind === kind));
  return (
    <>
      {rows.length > 0 && (
        <Group title={t('next.connectors.connected')}>
          {rows.map(({ item, leaving }) => (
            <ConnectorRow
              key={item.id}
              conn={item}
              title={titleOf(item.connector)}
              leaving={leaving}
              onCheck={onCheck}
              onRemove={onRemove}
            />
          ))}
        </Group>
      )}
      <Group title={t('next.connectors.title')} foot={t('next.connectors.foot')}>
        {kinds.map((kind) => (
          <div key={kind} className="hx-cx-kind">
            <div className="hx-cx-kind__title">{t(`next.connectors.kind.${kind}`)}</div>
            {catalog
              .filter((spec) => spec.kind === kind)
              .map((spec) => {
                const open = opened === spec.id;
                return (
                  <div key={spec.id} className="hx-cx-card" data-open={open || undefined}>
                    <button
                      type="button"
                      className="hx-cx-card__head"
                      aria-expanded={open}
                      onClick={() => setOpened(open ? null : spec.id)}
                    >
                      <KindGlyph kind={spec.kind} />
                      <span className="hx-cx-card__title">{spec.title}</span>
                      <Icon name="chevron-down" size="sm" className="hx-cx-card__chev" />
                    </button>
                    <ConnectorForm
                      spec={spec}
                      open={open}
                      onConnect={onConnect}
                      onClose={() => setOpened(null)}
                    />
                  </div>
                );
              })}
          </div>
        ))}
      </Group>
    </>
  );
};

export default ConnectorsSection;
