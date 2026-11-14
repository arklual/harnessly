// The voice mode (HRN-1466): a button in the composer and the conversation over the screen — an orb that breathes with
// whoever speaks, who has the floor, the last lines said, the microphone and the end. Esc or the cross ends it.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@/next/i18n';
import { loadVoiceState, type IVoiceState, type TVoiceMode } from '@/next/features/voice-live/api';
import {
  CALL,
  FLOOR,
  useVoiceCall,
  VOICE_FAIL,
  type IVoiceLine,
  type IVoiceTask,
  type TVoiceFail,
} from '@/next/features/voice-live/use-voice-call';
import type { MachineId } from '@/next/protocol/v2';
import { goTo, ROUTE } from '@/next/routes/routes';
import { RoundButton } from '@/next/ui/button';
import Icon from '@/next/ui/icon';
import { usePortalContainer } from '@/next/ui/portal';
import { usePresence } from '@/next/ui/presence';
import '@/next/styles/voice-live.css';

const EXIT_MS = 240;
const SHOWN_LINES = 4;

const failKey = (fail: TVoiceFail) => `next.chatgpt.voice.fail.${fail}`;

export interface IVoiceLiveControls {
  /** Tells the voice what a task came to, or a quiet note on how it goes. */
  say: (text: string, task?: string, speak?: boolean) => Promise<boolean>;
}

interface IVoiceLiveProps {
  machine: MachineId;
  mode: TVoiceMode;
  /** A few lines about where the voice was opened (the chat, the open design). */
  context: () => string;
  /** Something the agent is doing for the voice now: shown under the orb. */
  working?: boolean;
  onTask?: (task: IVoiceTask, controls: IVoiceLiveControls) => void;
  onEnd?: (lines: IVoiceLine[]) => void;
  /** Lets the owner reach the call (to say results) while it is on. */
  controlsRef?: { current: IVoiceLiveControls | null };
}

const floorKey = (floor: string, muted: boolean) => {
  if (muted) return 'next.chatgpt.voice.muted';
  if (floor === FLOOR.speaking) return 'next.chatgpt.voice.speaking';
  if (floor === FLOOR.thinking) return 'next.chatgpt.voice.thinking';
  return 'next.chatgpt.voice.listening';
};

const VoiceLive = ({
  machine,
  mode,
  context,
  working = false,
  onTask,
  onEnd,
  controlsRef,
}: IVoiceLiveProps) => {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<IVoiceState | null>(null);
  const container = usePortalContainer();
  const {
    call,
    floor,
    fail: callFail,
    lines: said,
    muted,
    start,
    stop,
    toggleMute,
    say,
    orb,
  } = useVoiceCall({
    machine,
    mode,
    voice: state?.voice ?? '',
    context,
    onTask: (task, say) => onTask?.(task, { say }),
    onEnd,
  });
  useEffect(() => {
    if (controlsRef) controlsRef.current = call === CALL.live ? { say } : null;
  }, [controlsRef, call, say]);
  const shown = usePresence(open ? true : null, EXIT_MS);

  // The state is read when the button is pressed: the switch may have changed in Settings since.
  const begin = async () => {
    setOpen(true);
    const st = await loadVoiceState(machine).catch(() => null);
    setState(st);
    if (st?.ready) void start();
  };
  const end = () => {
    stop();
    setOpen(false);
  };

  // The button stands only where the person turned the voice mode on.
  useEffect(() => {
    let live = true;
    void loadVoiceState(machine)
      .then((st) => live && setState(st))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [machine]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') end();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // end reads the call's own refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  let blocked: TVoiceFail | null = null;
  if (state && !state.subscription) blocked = VOICE_FAIL.off;
  else if (state && !state.signedIn) blocked = VOICE_FAIL.noLogin;
  const fail = blocked ?? (call === CALL.failed ? callFail : null);

  let status: ReactNode;
  if (fail) status = t(failKey(fail));
  else if (call === CALL.ended) status = t('next.chatgpt.voice.ended');
  else if (call === CALL.live) status = t(floorKey(floor, muted));
  else status = t('next.chatgpt.voice.connecting');

  const lines = said.slice(-SHOWN_LINES);
  const overlay = shown.value && (
    <div
      className="hx-voice"
      data-state={shown.state}
      data-floor={call === CALL.live ? floor : call}
      role="dialog"
      aria-modal="true"
      aria-label={t('next.chatgpt.voice.button')}
    >
      <div className="hx-voice__stage">
        <span className="hx-voice__orb" ref={orb} aria-hidden="true">
          <i />
        </span>
        <p className="hx-voice__status" role="status" aria-live="polite">
          {status}
        </p>
        {working && call === CALL.live && (
          <p className="hx-voice__work">
            <Icon name="loader-circle" size="sm" />
            {t('next.chatgpt.voice.working')}
          </p>
        )}
        <div className="hx-voice__lines">
          {lines.length === 0 && call === CALL.live && (
            <p className="hx-voice__line" data-role="assistant">
              {t('next.chatgpt.voice.hello')}
            </p>
          )}
          {lines.map((line, i) => (
            <p
              key={said.length - lines.length + i}
              className="hx-voice__line"
              data-role={line.role}
              data-done={line.done || undefined}
            >
              {line.text.trim()}
            </p>
          ))}
        </div>
      </div>
      <div className="hx-voice__bar">
        {fail === VOICE_FAIL.off || fail === VOICE_FAIL.noLogin ? (
          <button
            type="button"
            className="hx-voice__btn"
            data-wide="true"
            onClick={() => {
              end();
              goTo({ kind: ROUTE.settings, section: 'accounts' });
            }}
          >
            {t('next.chatgpt.voice.settings')}
          </button>
        ) : null}
        {fail !== null && fail !== VOICE_FAIL.off && fail !== VOICE_FAIL.noLogin ? (
          <button type="button" className="hx-voice__btn" data-wide="true" onClick={() => void begin()}>
            {t('next.chatgpt.voice.again')}
          </button>
        ) : null}
        {call === CALL.ended && fail === null ? (
          <button type="button" className="hx-voice__btn" data-wide="true" onClick={() => void begin()}>
            {t('next.chatgpt.voice.again')}
          </button>
        ) : null}
        {call === CALL.live || call === CALL.connecting ? (
          <button
            type="button"
            className="hx-voice__btn"
            data-on={muted || undefined}
            aria-pressed={muted}
            aria-label={t(muted ? 'next.chatgpt.voice.unmute' : 'next.chatgpt.voice.mute')}
            onClick={toggleMute}
          >
            <Icon name={muted ? 'mic-off' : 'mic'} />
          </button>
        ) : null}
        <button
          type="button"
          className="hx-voice__btn"
          data-tone="end"
          aria-label={t('next.chatgpt.voice.close')}
          onClick={end}
        >
          <Icon name="x" />
        </button>
      </div>
    </div>
  );

  if (!state?.subscription && !open) return null;
  return (
    <>
      <RoundButton icon="audio-lines" label={t('next.chatgpt.voice.button')} onClick={() => void begin()} />
      {overlay && (container?.current ? createPortal(overlay, container.current) : overlay)}
    </>
  );
};

export default VoiceLive;
