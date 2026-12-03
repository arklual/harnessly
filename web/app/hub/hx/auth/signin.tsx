// /signin and /signup on the new hub's kit. The logic is in flow.ts; the buttons come from
// /api/config: passkey, GitHub, Яндекс, every OpenID provider and, always, e-mail.
import { clock } from '../../lib/format';
import { t } from '../../lib/i18n';
import { Link } from '../../lib/router';
import { useAuthFlow } from './flow';
import { Btn, Icon } from '../ui';
import { AuthFrame, Note, Or, Problem } from './frame';
import { HxOtp } from './otp';

export const HxAuth = ({ mode }: { mode: 'signin' | 'signup' }) => {
  const f = useAuthFlow(mode);
  const { config, login, phase, email, code, busy, error, codeBad, redirectError } = f;
  const hasOthers = f.passkey || f.oauth.length > 0;
  const byMail = config.auth.email.mode !== 'off';
  const closed = !login && config.signup === 'invite';

  const isCloud = (config as { edition?: string }).edition === 'cloud';
  const hasOidc = f.oauth.some((p) => p.kind === 'oidc');
  const tag = isCloud ? 'cloud' : 'хаб';

  if (phase === 'entering') {
    return (
      <AuthFrame title={t('auth.entering')} tag={tag}>
        <div className="hxa__center" role="status">
          <Icon i="loader-circle" />
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={login ? t('auth.signinTitle') : t('auth.signupTitle')}
      tag={tag}
      lead={
        phase === 'sent'
          ? undefined
          : login
            ? hasOidc
              ? 'Войдите корпоративным аккаунтом или по коду на почту.'
              : 'Единое рабочее пространство для агентов Claude и Codex.'
            : t('auth.lead')
      }
      footer={
        phase === 'form' && (
          <div className="hxa__stack">
            <p className="hxa__note">
              {login ? t('auth.noAccount') : t('auth.haveAccount')}{' '}
              <Link to={f.switchHref}>{login ? t('auth.create') : t('auth.signin')}</Link>
            </p>
            {config.termsUrl && (
              <p className="hxa__note">
                {t('auth.termsBefore')}{' '}
                <a href={config.termsUrl} target="_blank" rel="noreferrer">
                  {t('auth.termsLink')}
                </a>
                .
              </p>
            )}
          </div>
        )
      }
    >
      {phase === 'form' && closed && !hasOthers ? (
        <Problem
          title={t('authx.closed.title')}
          text={t('authx.closed.text')}
          actions={
            <Link to={f.switchHref} className="hx-btn" data-variant="primary">
              {t('auth.signin')}
            </Link>
          }
        />
      ) : null}
      {phase === 'form' && !(closed && !hasOthers) && (
        <>
          {redirectError && <Note tone="danger">{redirectError}</Note>}
          {closed && <Note>{t('auth.inviteOnly')}</Note>}
          {f.oauth.map((p) => (
            <button
              key={p.id}
              type="button"
              className="hxa__oauth"
              data-primary={p.kind === 'oidc' ? '' : undefined}
              onClick={() => f.startOauth(p.id)}
            >
              <Icon i={p.kind === 'github' ? 'git-branch' : p.kind === 'oidc' ? 'shield-check' : 'log-in'} />
              {p.kind === 'oidc' ? `Войти через ${p.name}` : `Продолжить с ${p.name}`}
            </button>
          ))}
          {f.passkey && (
            <Btn
              variant={hasOidc ? 'outline' : 'primary'}
              size="lg"
              data-block=""
              icon="key-round"
              busy={busy === 'passkey'}
              onClick={() => void f.signInWithPasskey()}
            >
              {busy === 'passkey' ? t('auth.passkeyBusy') : t('auth.passkey')}
            </Btn>
          )}
          {hasOthers && byMail && <Or>или по коду на почту</Or>}
          {byMail && (
            <form
              className="hxa__stack"
              onSubmit={(e) => {
                e.preventDefault();
                void f.send();
              }}
            >
              <input
                className="hx-set__input"
                type="email"
                autoComplete="email"
                aria-label={t('auth.mail')}
                placeholder="name@company.com"
                value={email}
                onChange={(e) => f.setEmail(e.target.value)}
                aria-invalid={error ? true : undefined}
                autoFocus={!hasOthers}
              />
              <Btn
                type="submit"
                variant={hasOthers ? 'outline' : 'primary'}
                size="lg"
                data-block=""
                busy={busy === 'send'}
              >
                {t('auth.getCode')}
              </Btn>
              {error && (
                <p className="hxa__err" role="alert">
                  <Icon i="circle-alert" />
                  {error}
                </p>
              )}
            </form>
          )}
          {config.auth.email.mode === 'log' && <p className="hxa__note">{t('auth.logMode')}</p>}
        </>
      )}

      {phase === 'sent' && (
        <>
          <div className="hxa__sent">
            <Icon i="mail" />
            <span>
              {t('auth.sentTo')} <b>{email}</b>
            </span>
            <Btn variant="ghost" size="sm" onClick={f.changeEmail}>
              {t('auth.change')}
            </Btn>
          </div>
          <div className="hxa__field">
            <span className="hxa__label">{t('auth.codeLabel')}</span>
            <HxOtp value={code} onChange={f.onCode} busy={busy === 'code'} invalid={codeBad} />
          </div>
          {error && (
            <p className="hxa__err" role="alert">
              <Icon i="circle-alert" />
              {error}
            </p>
          )}
          <Btn
            variant="primary"
            size="lg"
            data-block=""
            busy={busy === 'code'}
            onClick={() => code.length === 6 && void f.verify(code)}
          >
            {t('auth.continue')}
          </Btn>
          <p className="hxa__note">
            {f.secondsLeft > 0 ? (
              <>
                {t('auth.resendIn')} <b>{clock(f.secondsLeft)}</b>
              </>
            ) : (
              <button
                type="button"
                className="hxa__link"
                onClick={() => void f.send()}
                disabled={busy === 'send'}
              >
                {t('auth.resend')}
              </button>
            )}
          </p>
          {config.auth.email.mode === 'log' && <p className="hxa__note">{t('auth.logMode')}</p>}
        </>
      )}
    </AuthFrame>
  );
};
