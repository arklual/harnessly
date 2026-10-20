import { useId, useRef, useState, type FormEvent } from 'react';
import dayjs from 'dayjs';
import useMinuteClock from '@/components/agents/sidebar/use-minute-clock';
import { KeyRound, MoreHorizontal, Plus } from 'lucide-react';
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  CHIP_TONE,
  CONFIRM_TONE,
  LAYER_ALIGN,
  TW_MENU_KIND,
  TwBadge,
  TwButton,
  TwConfirm,
  TwDialog,
  TwMenuButton,
  TwSpinner,
  type TTwMenuEntry,
} from '@/components/agents/ui';
import useVaultEntries from '@/hooks/use-vault-entries';
import { compactAge } from '@/lib/hl-compact-time';
import {
  createVaultEntry,
  deleteVaultEntry,
  fetchVaultAudit,
  revokeVaultGrants,
  updateVaultEntry,
  vaultChanged,
} from '@/lib/hl-vault-client';
import { canonicalVaultOrigin } from '@/lib/vault/vault-origin';
import {
  VAULT_MAX_LABEL,
  VAULT_MAX_LOGIN,
  VAULT_MAX_PASSWORD,
  type IVaultAuditEvent,
  type IVaultEntry,
} from '@/types/vault';

type TForm = { kind: 'create'; canShare: boolean } | { kind: 'edit'; entry: IVaultEntry };
type TConfirm = { kind: 'delete' | 'revoke'; entry: IVaultEntry };

const failure = (error: unknown): string => (error instanceof Error ? error.message : 'Сейф не ответил');

const hostOf = (origin: string): string => origin.replace(/^https:\/\//, '');

const usedText = (entry: IVaultEntry, now: number): string => {
  if (!entry.lastUsedAt) return `добавлена ${dayjs(entry.createdAt).format('DD.MM.YYYY')}`;
  const age = compactAge(Date.parse(entry.lastUsedAt), now);
  return age === 'сейчас' ? 'подставлена только что' : `подставлена ${age} назад`;
};

interface IEntryFormProps {
  form: TForm;
  onClose: () => void;
}

/** The password lives in this form's state only until it is sent; the field is never filled from the safe. */
const EntryForm = ({ form, onClose }: IEntryFormProps) => {
  const editing = form.kind === 'edit';
  const formId = useId();
  const ids = { origin: useId(), login: useId(), password: useId(), label: useId(), shared: useId() };
  const firstRef = useRef<HTMLInputElement>(null);
  const [origin, setOrigin] = useState(editing ? form.entry.origin : '');
  const [login, setLogin] = useState(editing ? form.entry.login : '');
  const [password, setPassword] = useState('');
  const [label, setLabel] = useState(editing ? (form.entry.label ?? '') : '');
  const [shared, setShared] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canonical = canonicalVaultOrigin(origin.trim());
  const valid = !!canonical && login.trim().length > 0 && (editing || password.length > 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || pending || !canonical) {
      if (!canonical && origin) setError('Адрес сайта: https://хост[:порт], без пути');
      return;
    }
    setPending(true);
    setError(null);
    try {
      if (form.kind === 'edit') {
        await updateVaultEntry(form.entry.id, {
          ...(login.trim() !== form.entry.login ? { login: login.trim() } : {}),
          ...(password ? { password } : {}),
          label: label.trim() || null,
        });
      } else {
        await createVaultEntry({ origin: canonical, login: login.trim(), password, label, shared });
      }
      setPassword('');
      vaultChanged();
      onClose();
    } catch (err) {
      setError(failure(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <TwDialog
      open
      onClose={onClose}
      dismissible={!pending}
      title={editing ? 'Изменить запись' : 'Новая запись в сейфе'}
      description="Пароль уходит в сейф на шлюзе и больше не показывается: ни здесь, ни агенту."
      initialFocusRef={firstRef}
      className="tw-vault-form-dialog"
      footer={
        <>
          <TwButton variant={BUTTON_VARIANT.ghost} onClick={onClose} aria-disabled={pending || undefined}>
            Отмена
          </TwButton>
          <TwButton
            variant={BUTTON_VARIANT.primary}
            type="submit"
            form={formId}
            pending={pending}
            disabled={!valid}
          >
            Сохранить
          </TwButton>
        </>
      }
    >
      <form
        id={formId}
        className="tw-sform tw-vault-form"
        autoComplete="off"
        onSubmit={(event) => void submit(event)}
      >
        <label htmlFor={ids.origin} className="tw-sform-label">
          Сайт
        </label>
        <input
          ref={editing ? undefined : firstRef}
          id={ids.origin}
          className="tw-sform-input"
          value={origin}
          readOnly={editing}
          inputMode="url"
          placeholder="https://stand.example.com"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!!origin && !canonical}
          onChange={(event) => setOrigin(event.target.value)}
        />
        <label htmlFor={ids.login} className="tw-sform-label">
          Логин
        </label>
        <input
          ref={editing ? firstRef : undefined}
          id={ids.login}
          className="tw-sform-input"
          value={login}
          maxLength={VAULT_MAX_LOGIN}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setLogin(event.target.value)}
        />
        <label htmlFor={ids.password} className="tw-sform-label">
          {editing ? 'Новый пароль (пусто — оставить прежний)' : 'Пароль'}
        </label>
        <input
          id={ids.password}
          type="password"
          className="tw-sform-input"
          value={password}
          maxLength={VAULT_MAX_PASSWORD}
          autoComplete="new-password"
          onChange={(event) => setPassword(event.target.value)}
        />
        <label htmlFor={ids.label} className="tw-sform-label">
          Подпись
        </label>
        <input
          id={ids.label}
          className="tw-sform-input"
          value={label}
          maxLength={VAULT_MAX_LABEL}
          placeholder="Например, стенд Афродиты, роль админа"
          autoComplete="off"
          onChange={(event) => setLabel(event.target.value)}
        />
        {form.kind === 'create' && form.canShare && (
          <label htmlFor={ids.shared} className="tw-vault-check">
            <input
              id={ids.shared}
              type="checkbox"
              checked={shared}
              onChange={(event) => setShared(event.target.checked)}
            />
            <span>Общая запись: видят все участники сейфа</span>
          </label>
        )}
        {error && (
          <p role="alert" className="tw-ui-confirm-error">
            {error}
          </p>
        )}
      </form>
    </TwDialog>
  );
};

const ACTION_TEXT: Record<string, string> = {
  create: 'добавлена',
  update: 'изменена',
  'update-password': 'сменён пароль',
  delete: 'удалена',
  reveal: 'подстановка',
  approve: 'разрешено агенту',
  deny: 'отказ агенту',
  revoke: 'разрешения отозваны',
};

const OUTCOME_TEXT: Record<string, string> = {
  ok: '',
  'origin-mismatch': 'не тот сайт',
  'rate-limited': 'слишком часто',
  'needs-approval': 'ждал подтверждения',
  'decrypt-failed': 'не расшифровалась',
  denied: '',
};

const AuditList = () => {
  const [events, setEvents] = useState<IVaultAuditEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) fetchVaultAudit().then(setEvents, (err: unknown) => setError(failure(err)));
  };
  return (
    <section className="tw-vault-audit" aria-label="Журнал сейфа">
      <button type="button" className="tw-vault-audit-toggle" aria-expanded={open} onClick={toggle}>
        Журнал
      </button>
      {open && error && (
        <p className="tw-rpane-muted" role="alert">
          {error}
        </p>
      )}
      {open && !error && events === null && <TwSpinner />}
      {open && events?.length === 0 && <p className="tw-rpane-muted">Пока пусто.</p>}
      {open && !!events?.length && (
        <ol className="tw-vault-audit-list">
          {events.map((event, index) => (
            <li key={`${event.at}-${index}`} className="tw-vault-audit-row">
              <time dateTime={event.at}>{dayjs(event.at).format('DD.MM HH:mm')}</time>
              <span>{event.actor === 'agent' ? 'агент' : 'вы'}</span>
              <span>
                {ACTION_TEXT[event.action] ?? event.action}
                {OUTCOME_TEXT[event.outcome] ? ` · ${OUTCOME_TEXT[event.outcome]}` : ''}
              </span>
              <span className="tw-vault-muted">{event.origin ? hostOf(event.origin) : ''}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};

/**
 * TCK-2708. «Сейф» in the right panel: the person's passwords for our sites, listed without values. There is no way to
 * show or copy a password; it is used only by «Войти как …» in the browser tab and by an agent the person allowed.
 */
const VaultTab = () => {
  const { view, refresh } = useVaultEntries();
  const [form, setForm] = useState<TForm | null>(null);
  const [confirm, setConfirm] = useState<TConfirm | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const now = useMinuteClock();

  const runConfirm = async () => {
    if (!confirm) return;
    setPending(true);
    setConfirmError(null);
    try {
      if (confirm.kind === 'delete') await deleteVaultEntry(confirm.entry.id);
      else await revokeVaultGrants(confirm.entry.id);
      setConfirm(null);
      vaultChanged();
    } catch (error) {
      setConfirmError(failure(error));
    } finally {
      setPending(false);
    }
  };

  if (view.kind === 'loading')
    return (
      <div className="tw-vault">
        <TwSpinner />
      </div>
    );
  if (view.kind === 'off' || view.kind === 'failed') {
    return (
      <div className="tw-rpane-empty tw-vault-off">
        <KeyRound />
        <strong>{view.kind === 'off' ? 'Сейф выключен' : 'Сейф не ответил'}</strong>
        <p>{view.kind === 'off' ? view.reason : view.message}</p>
        {view.kind === 'failed' && (
          <TwButton size={BUTTON_SIZE.sm} onClick={refresh}>
            Повторить
          </TwButton>
        )}
      </div>
    );
  }

  const menu = (entry: IVaultEntry): TTwMenuEntry[] => [
    ...(entry.mine
      ? [
          {
            kind: TW_MENU_KIND.action,
            id: 'edit',
            label: 'Изменить',
            onSelect: () => setForm({ kind: 'edit', entry }),
          },
        ]
      : []),
    {
      kind: TW_MENU_KIND.action,
      id: 'revoke',
      label: 'Отозвать разрешения агентов',
      onSelect: () => setConfirm({ kind: 'revoke', entry }),
    },
    ...(entry.mine
      ? [
          {
            kind: TW_MENU_KIND.action,
            id: 'delete',
            label: 'Удалить',
            onSelect: () => setConfirm({ kind: 'delete', entry }),
          },
        ]
      : []),
  ];

  return (
    <div className="tw-vault">
      <header className="tw-vault-head">
        <p className="tw-vault-intro">
          Пароли наших сайтов. Браузер подставляет их сам: кнопкой «Войти как …» во вкладке «Браузер» или по
          просьбе агента, которую вы подтвердили.
        </p>
        <TwButton
          size={BUTTON_SIZE.sm}
          variant={BUTTON_VARIANT.primary}
          icon={<Plus />}
          onClick={() => setForm({ kind: 'create', canShare: view.status.canShare })}
        >
          Добавить
        </TwButton>
      </header>
      {view.entries.length === 0 ? (
        <p className="tw-rpane-muted">В сейфе пока ничего нет.</p>
      ) : (
        <ul className="tw-vault-list">
          {view.entries.map((entry) => (
            <li key={entry.id} className="tw-vault-row">
              <div className="tw-vault-row-main">
                <span className="tw-vault-host" title={entry.origin}>
                  {hostOf(entry.origin)}
                </span>
                <span className="tw-vault-login-name">
                  {entry.login}
                  {entry.label && <span className="tw-vault-muted"> · {entry.label}</span>}
                </span>
                <span className="tw-vault-meta">
                  <TwBadge tone={entry.shared ? CHIP_TONE.accent : CHIP_TONE.neutral}>
                    {entry.shared ? 'Общая' : 'Личная'}
                  </TwBadge>
                  <span className="tw-vault-muted">{usedText(entry, now)}</span>
                </span>
              </div>
              <TwMenuButton
                items={menu(entry)}
                menuLabel={`${hostOf(entry.origin)} · ${entry.login}`}
                align={LAYER_ALIGN.end}
                className="tw-icon-button"
                aria-label={`Действия: ${entry.login} на ${hostOf(entry.origin)}`}
                title="Действия"
              >
                <MoreHorizontal />
              </TwMenuButton>
            </li>
          ))}
        </ul>
      )}
      <AuditList />
      {form && <EntryForm form={form} onClose={() => setForm(null)} />}
      <TwConfirm
        open={!!confirm}
        tone={CONFIRM_TONE.danger}
        title={
          confirm?.kind === 'delete'
            ? `Удалить ${confirm.entry.login} на ${hostOf(confirm.entry.origin)}?`
            : 'Отозвать разрешения агентов?'
        }
        description={
          confirm?.kind === 'delete'
            ? 'Запись и все разрешения агентам пропадут.'
            : 'Агенты снова будут спрашивать вас перед входом с этой записью.'
        }
        confirmLabel={confirm?.kind === 'delete' ? 'Удалить' : 'Отозвать'}
        pending={pending}
        error={confirmError}
        onConfirm={() => void runConfirm()}
        onCancel={() => {
          setConfirm(null);
          setConfirmError(null);
        }}
      />
    </div>
  );
};

export default VaultTab;
