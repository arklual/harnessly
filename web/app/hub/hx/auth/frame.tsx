// One card on the new hub's tokens for sign-in, sign-up, the invitation and the organization step. The entrance is
// motion.css's (`hx-enter`, cascaded by `--i`); the theme button is the shell's own.
import { type ReactNode, useEffect, useState } from 'react';

import { useTheme } from '@kit';

import { Btn, Icon } from '../ui';
import { useHxTheme } from '../theme';

const BrandLogo = () => (
  <svg className="hxa__logo" viewBox="0 0 1024 1024" aria-hidden="true">
    <rect width="1024" height="1024" rx="224" fill="#0B0D10" />
    <path
      transform="translate(235.1 712.2)"
      fill="#F2F2EE"
      d="M29.12 -400.4H135.72V0H29.12ZM244.4 -305.76Q287.56 -305.76 317.46 -288.6Q347.36 -271.44 363.48 -240.24Q379.6 -209.04 379.6 -166.4V0H273V-150.8Q273 -184.08 256.1 -201.76Q239.2 -219.44 207.48 -219.44Q185.64 -219.44 169.26 -210.08Q152.88 -200.72 144.3 -183.56Q135.72 -166.4 135.72 -143L102.44 -160.16Q108.68 -207.48 128.96 -239.98Q149.24 -272.48 179.14 -289.12Q209.04 -305.76 244.4 -305.76Z"
    />
    <circle cx="715.6" cy="668" r="44.2" fill="#D4FF3A" />
  </svg>
);

export const AuthFrame = ({
  title,
  lead,
  tag,
  wide,
  children,
  footer,
}: {
  title: string;
  lead?: string;
  tag?: string;
  wide?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) => {
  const theme = useHxTheme();
  const { resolved, setMode } = useTheme();
  // The entrance plays once the page has painted: `data-play` flips from 0 to 1.
  const [play, setPlay] = useState('0');
  useEffect(() => {
    const id = requestAnimationFrame(() => setPlay('1'));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div className="hx-root hxa" data-hx-theme={theme} data-play={play}>
      <main className={`hxa__card${wide ? ' hxa__card--wide' : ''} hx-enter`} data-enter="up">
        <div className="hxa__brand">
          <span className="hxa__brand-logo" aria-hidden="true">
            <BrandLogo />
          </span>
          <span className="hxa__brand-name">harnessly</span>
          <span className="hxa__brand-tag">{tag ?? 'хаб'}</span>
          <Btn
            variant="ghost"
            shape="icon"
            size="sm"
            aria-label={resolved === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
            onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')}
          >
            <Icon i={resolved === 'dark' ? 'sun' : 'moon'} />
          </Btn>
        </div>
        <div className="hxa__head hx-enter" data-enter="up" style={{ '--i': 1 } as React.CSSProperties}>
          <h1 className="hxa__title">{title}</h1>
          {lead && <p className="hxa__lead">{lead}</p>}
        </div>
        <div className="hxa__stack hx-enter" data-enter="up" style={{ '--i': 2 } as React.CSSProperties}>
          {children}
        </div>
        {footer && (
          <div className="hx-enter" data-enter="fade" style={{ '--i': 3 } as React.CSSProperties}>
            {footer}
          </div>
        )}
      </main>
    </div>
  );
};

export const Or = ({ children }: { children: ReactNode }) => <div className="hxa__or">{children}</div>;

/** A message in the card: info (grey), warn or danger. */
export const Note = ({
  tone,
  icon,
  children,
}: {
  tone?: 'warn' | 'danger';
  icon?: string;
  children: ReactNode;
}) => (
  <div className="hxa__msg" data-tone={tone} role={tone === 'danger' ? 'alert' : undefined}>
    <Icon i={icon ?? (tone ? 'circle-alert' : 'info')} />
    <span>{children}</span>
  </div>
);

/** A screen that explains why the way is closed (expired, closed, not trusted) and gives one next step. */
export const Problem = ({
  title,
  text,
  tone = 'warn',
  icon = 'triangle-alert',
  actions,
}: {
  title: string;
  text: string;
  tone?: 'warn' | 'danger';
  icon?: string;
  actions?: ReactNode;
}) => (
  <div className="hxa__center" role="alert">
    <span className="hxa__badge" data-tone={tone}>
      <Icon i={icon} />
    </span>
    <strong>{title}</strong>
    <span>{text}</span>
    {actions && <div className="hxa__actions">{actions}</div>}
  </div>
);
