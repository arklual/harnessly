// What an app or an agent asks the person through the smart notice's open slot (HRN-955), drawn in the black plate:
// a status, a progress, a choice, a confirmation, a one-line field, code cells or a view of its own. The machine
// (internal/noticeslot) checks the description and the answer; the page draws only these ready elements.
//
// Never a password, a key or a sign-in: no kind has a password field, a view of its own loses any password input, and a
// typed text that looks like a key stays here with a pointer to the safe.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import CodeField, { CODE_FIELD, type TCodeFieldState } from '@/next/ui/code-field';
import { looksSecret } from './looks-secret';

export const SLOT_KIND = {
  status: 'status',
  progress: 'progress',
  choice: 'choice',
  confirm: 'confirm',
  field: 'field',
  code: 'code',
  custom: 'custom',
} as const;
export type TSlotKind = (typeof SLOT_KIND)[keyof typeof SLOT_KIND];

export const SLOT_SOURCE = { app: 'app', agent: 'agent' } as const;
export type TSlotSource = (typeof SLOT_SOURCE)[keyof typeof SLOT_SOURCE];

/** Who asks: the label over the plate, which the caller cannot change. */
export interface ISlotSource {
  kind: TSlotSource;
  id: string;
  name: string;
}

/** An open notice of the slot as the machine lists it (GET /api/platform/notices). */
export interface ISlotNotice {
  id: string;
  kind: TSlotKind;
  title: string;
  text?: string;
  icon?: string;
  options?: readonly string[];
  own?: boolean;
  yes?: string;
  no?: string;
  danger?: boolean;
  placeholder?: string;
  digits?: number;
  progress?: number;
  view?: string;
  source: ISlotSource;
  conversation?: string;
  createdAt: number;
  expiresAt: number;
  queued?: boolean;
}

/** What became of an answer: taken, refused as looking like a key, or not sent. */
export const SLOT_ANSWER = { ok: 'ok', secret: 'secret', failed: 'failed' } as const;
export type TSlotAnswer = (typeof SLOT_ANSWER)[keyof typeof SLOT_ANSWER];

const ICON_OF: Record<TSlotKind, string> = {
  status: 'info',
  progress: 'loader-circle',
  choice: 'list-checks',
  confirm: 'circle-question-mark',
  field: 'square-pen',
  code: 'key-round',
  custom: 'layout-grid',
};

export const slotIcon = (n: ISlotNotice): string => n.icon ?? ICON_OF[n.kind];

/** The kinds that wait for the person (the others only tell). */
export const slotWaits = (kind: TSlotKind): boolean =>
  kind !== SLOT_KIND.status && kind !== SLOT_KIND.progress;

/** «Приложение» or «Агент», over the source's name. */
export const sourceLabel = (s: ISlotSource): string =>
  t(s.kind === SLOT_SOURCE.app ? 'next.smart.slot.fromApp' : 'next.smart.slot.fromAgent');

/** The tokens a view of its own is drawn with, and the small kit of classes built on them; nothing else reaches it. */
const VIEW_KIT = `
:root{--ink-bg:#000;--ink-fg:#fff;--ink-fg2:rgba(255,255,255,.64);--ink-fg3:rgba(255,255,255,.44);
--ink-fill:rgba(255,255,255,.08);--ink-fill2:rgba(255,255,255,.14);--ink-line:rgba(255,255,255,.08);
--ink-danger:#ff6b6b;--ink-radius:12px;--ink-radius-lg:16px;--ink-gap:8px;
--ink-font:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;color-scheme:dark}
*{box-sizing:border-box;font-family:var(--ink-font)!important}
html,body{margin:0;background:transparent;color:var(--ink-fg);font-size:13px;line-height:1.4}
input[type=password],[autocomplete$=password]{display:none!important}
.ink-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:var(--ink-gap)}
.ink-row{display:flex;gap:var(--ink-gap);align-items:center;flex-wrap:wrap}
.ink-end{justify-content:flex-end;margin-top:var(--ink-gap)}
.ink-tile{border:0;border-radius:var(--ink-radius);background:var(--ink-fill2);color:var(--ink-fg2);min-height:64px;
padding:10px;display:grid;place-items:center;cursor:pointer;font-size:12px}
.ink-tile[data-on]{box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.7);color:var(--ink-fg)}
.ink-btn{border:0;border-radius:999px;background:var(--ink-fg);color:var(--ink-bg);padding:7px 14px;font-weight:600;cursor:pointer}
.ink-btn[data-tone=soft]{background:var(--ink-fill2);color:var(--ink-fg)}
.ink-text{color:var(--ink-fg2)}.ink-muted{color:var(--ink-fg3);font-size:12px}
.ink-panel{border-radius:var(--ink-radius-lg);background:var(--ink-fill);padding:12px}
`;

/** Builds the sandboxed document of a view of its own: its styles and inline styles go, the kit and the answer bridge
 *  come in; nothing loads from outside (the policy forbids every address). */
const viewDocument = (view: string): string => {
  const doc = new DOMParser().parseFromString(`<body>${view}</body>`, 'text/html');
  for (const el of doc.querySelectorAll('style, link, meta, base, iframe, object, embed, form')) el.remove();
  for (const el of doc.querySelectorAll('[style]')) el.removeAttribute('style');
  for (const el of doc.querySelectorAll('input')) {
    if (el.type === 'password' || (el.getAttribute('autocomplete') ?? '').endsWith('password')) el.remove();
  }
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src 'none'";
  const bridge =
    "window.notice={answer:function(v){parent.postMessage({type:'harnessly/notice.answer',value:v},'*')}};" +
    "new ResizeObserver(function(){parent.postMessage({type:'harnessly/notice.size',height:document.documentElement.scrollHeight},'*')}).observe(document.documentElement);";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${VIEW_KIT}</style></head><body>${doc.body.innerHTML}<script>${bridge}</script></body></html>`;
};

const VIEW_MAX_H = 320;

/** A view of its own: a sandbox (scripts, no origin, no forms, no navigation) that answers with notice.answer(value). */
const SlotView = ({ view, onAnswer }: { view: string; onAnswer: (value: unknown) => void }) => {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(120);
  const [doc] = useState(() => viewDocument(view));
  useEffect(() => {
    const on = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const data = event.data as { type?: unknown; value?: unknown; height?: unknown };
      if (data.type === 'harnessly/notice.size' && typeof data.height === 'number')
        setHeight(Math.max(40, Math.min(VIEW_MAX_H, Math.ceil(data.height))));
      if (data.type === 'harnessly/notice.answer') onAnswer(data.value);
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [onAnswer]);
  return (
    <iframe
      ref={frame}
      className="hx-sn__view"
      title={t('next.smart.slot.view')}
      sandbox="allow-scripts"
      srcDoc={doc}
      height={height}
    />
  );
};

/** The open card's body for a notice of the slot. `field` is the card's own field (choice's own words, a field). */
const SlotBody = ({
  notice,
  busy,
  run,
  field,
  onSlot,
  onDismiss,
}: {
  notice: ISlotNotice;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
  /** The card's field, drawn by the card (it carries the voice); `check` stops a text before it is sent. */
  field: (placeholder: string, onSend: (text: string) => void, check: (text: string) => boolean) => ReactNode;
  onSlot: (notice: ISlotNotice, value: unknown) => Promise<TSlotAnswer>;
  onDismiss: (notice: ISlotNotice) => Promise<void>;
}) => {
  const [secret, setSecret] = useState(false);
  const [code, setCode] = useState('');
  const [codeState, setCodeState] = useState<TCodeFieldState>(CODE_FIELD.idle);
  const send = (value: unknown) =>
    run(async () => {
      const took = await onSlot(notice, value);
      setSecret(took === SLOT_ANSWER.secret);
    });
  const check = (text: string) => {
    const bad = looksSecret(text);
    setSecret(bad);
    return !bad;
  };
  const warn = secret && (
    <p className="hx-sn__warn" role="alert">
      <Icon name="shield-x" size="sm" />
      {t('next.smart.slot.secret')}
    </p>
  );
  const head = (
    <>
      <p className="hx-sn__q">{notice.title}</p>
      {notice.text && <p className="hx-sn__why">{notice.text}</p>}
    </>
  );

  switch (notice.kind) {
    case SLOT_KIND.status:
      return head;
    case SLOT_KIND.progress:
      return (
        <>
          {head}
          <progress className="hx-sn__tone" value={notice.progress} max={1} aria-label={notice.title} />
        </>
      );
    case SLOT_KIND.choice:
      return (
        <>
          {head}
          <div className="hx-sn__opts">
            {(notice.options ?? []).map((label, i) => (
              <button
                key={label}
                type="button"
                className="hx-sn__opt"
                data-sn-action
                disabled={busy}
                onClick={() => send({ choice: i })}
              >
                {i < 9 && <kbd className="hx-sn__kbd">{i + 1}</kbd>}
                {label}
              </button>
            ))}
          </div>
          {notice.own && field(t('next.smart.ownAnswer'), (text) => send({ text }), check)}
          {warn}
        </>
      );
    case SLOT_KIND.confirm:
      // What cannot be undone is red and never the first action: Enter and the keyboard land on «no».
      return (
        <>
          {head}
          <div className="hx-sn__row">
            <button
              type="button"
              className="hx-sn__btn"
              data-tone="soft"
              data-sn-action={notice.danger ? '' : undefined}
              disabled={busy}
              onClick={() => send(false)}
            >
              {notice.no || t('next.smart.slot.no')}
            </button>
            <button
              type="button"
              className="hx-sn__btn"
              data-tone={notice.danger ? 'danger' : undefined}
              data-sn-action={notice.danger ? undefined : ''}
              disabled={busy}
              onClick={() => send(true)}
            >
              {notice.yes || t('next.smart.slot.yes')}
            </button>
          </div>
        </>
      );
    case SLOT_KIND.field:
      return (
        <>
          {head}
          {field(notice.placeholder || t('next.smart.slot.field'), (text) => send(text), check)}
          {warn}
        </>
      );
    case SLOT_KIND.code:
      return (
        <>
          {head}
          <div className="hx-sn__code">
            <CodeField
              fromMessages={false}
              value={code}
              onChange={(value) => {
                setCode(value);
                if (codeState === CODE_FIELD.invalid) setCodeState(CODE_FIELD.idle);
              }}
              onComplete={(value) => {
                setCodeState(CODE_FIELD.busy);
                void onSlot(notice, value).then((took) => {
                  if (took === SLOT_ANSWER.ok) {
                    setCodeState(CODE_FIELD.done);
                    return;
                  }
                  setCode('');
                  setCodeState(CODE_FIELD.invalid);
                });
              }}
              length={notice.digits ?? 6}
              label={notice.title}
              state={codeState}
            />
          </div>
          <div className="hx-sn__row">
            <button
              type="button"
              className="hx-sn__btn"
              data-tone="soft"
              disabled={busy}
              onClick={() => run(() => onDismiss(notice))}
            >
              {t('next.smart.cancel')}
            </button>
          </div>
        </>
      );
    case SLOT_KIND.custom:
      return (
        <>
          {head}
          {notice.view && <SlotView view={notice.view} onAnswer={send} />}
          {warn}
        </>
      );
  }
};

export default SlotBody;
