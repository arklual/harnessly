// Dictation into a composer: the microphone records in the browser, the stop sends the whole recording to the machine
// and what was said is added to the field — nothing is sent. Cancel drops the recording (or the recognition under way)
// and leaves the field as it was; Esc stops. Without the voice feature or a recorder in the browser it is not offered.
import { useEffect, useRef, useState } from 'react';
import { transcribe } from '@/next/features/composer/voice-api';
import type { Recording } from '@/next/features/composer/types';
import { WordedError } from '@/next/core/net/worded';
import { hasFeature, useMachine } from '@/next/stores/machines';
import type { MachineId } from '@/next/protocol/v2';
import { locale, t } from '@/next/i18n';
import { toast } from '@/next/ui/toast';

interface ISession {
  rec: MediaRecorder;
  chunks: Blob[];
  abort: AbortController;
  cancelled: boolean;
}

const failureText = (failure: unknown) => {
  if (failure instanceof WordedError && failure.code === 'unsupported') return t('next.voice.unsupported');
  if (failure instanceof WordedError) return failure.message;
  return t('next.failure.http');
};

const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

export const useVoice = (machine: MachineId | null, text: string, setText: (value: string) => void) => {
  useMachine(machine);
  const [recording, setRecording] = useState<Recording | null>(null);
  const live = useRef<ISession | null>(null);
  const latest = useRef({ text, setText });
  useEffect(() => {
    latest.current = { text, setText };
  });

  const recognize = async (m: MachineId, session: ISession) => {
    try {
      const blob = new Blob(session.chunks, { type: session.rec.mimeType });
      const said = (await transcribe(m, blob, locale(), session.abort.signal)).text.trim();
      if (live.current !== session) return;
      const now = latest.current.text.trimEnd();
      if (said) latest.current.setText(now ? `${now} ${said}` : said);
      else toast(t('next.voice.silence'));
    } catch (failure) {
      if (!session.abort.signal.aborted)
        toast(t('next.voice.failed'), { tone: 'error', description: failureText(failure) });
    } finally {
      if (live.current === session) {
        live.current = null;
        setRecording(null);
      }
    }
  };

  const start = async () => {
    if (!machine || live.current) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast(t('next.voice.denied'), { tone: 'error' });
      return;
    }
    const session: ISession = {
      rec: new MediaRecorder(stream),
      chunks: [],
      abort: new AbortController(),
      cancelled: false,
    };
    session.rec.ondataavailable = (event) => {
      if (event.data.size > 0) session.chunks.push(event.data);
    };
    session.rec.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      if (!session.cancelled) void recognize(machine, session);
    };
    live.current = session;
    session.rec.start();
    setRecording({ startedAt: Date.now(), busy: false });
  };

  const finish = () => {
    const session = live.current;
    if (!session || session.rec.state === 'inactive') return;
    setRecording((now) => now && { ...now, busy: true });
    session.rec.stop();
  };

  const cancel = () => {
    const session = live.current;
    if (!session) return;
    session.cancelled = true;
    session.abort.abort();
    if (session.rec.state !== 'inactive') session.rec.stop();
    live.current = null;
    setRecording(null);
  };

  const listening = recording !== null && !recording.busy;
  useEffect(() => {
    if (!listening) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening]);

  useEffect(() => cancel, []);

  return {
    recording,
    onMic: machine && hasFeature(machine, 'voice') && canRecord() ? () => void start() : undefined,
    onCancelRecording: cancel,
    onFinishRecording: finish,
  };
};
