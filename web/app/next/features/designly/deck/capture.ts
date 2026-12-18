// The camera and the microphone for a recording. With the camera refused or missing the recording is made with the
// microphone alone, which the runtime is told (`camera: false`); with no microphone there is nothing to record.

import {
  LEVEL_EVERY_MS,
  PauseCutter,
  rmsOf,
  type IRecorderLike,
} from '@/next/features/designly/deck/recorder';

export interface ICapture {
  stream: MediaStream;
  camera: boolean;
}

export const canCapture = (): boolean =>
  typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

const AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true };

export const openCapture = async (): Promise<ICapture> => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: AUDIO,
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
    });
    return { stream, camera: true };
  } catch {
    // no camera, or it was refused: the voice alone still makes a talk; no microphone throws to the caller
    const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
    return { stream, camera: false };
  }
};

export const stopStream = (stream: MediaStream | null): void =>
  stream?.getTracks().forEach((track) => track.stop());

export interface IPauseWatch {
  /** A new stretch began elsewhere (the slide, a retake, a resume): its speech is counted from now. */
  reset: () => void;
  stop: () => void;
}

/**
 * Listens to the microphone's level and calls `cut` at the speaker's pauses (PauseCutter), for a recognition that
 * answers a stretch only once it ends. Null where the browser has no Web Audio: the stretches then end as before.
 */
export const watchPauses = (
  audio: MediaStream,
  cut: () => void,
  now: () => number = () => performance.now(),
): IPauseWatch | null => {
  let ctx: AudioContext;
  try {
    ctx = new AudioContext();
  } catch {
    return null;
  }
  const source = ctx.createMediaStreamSource(audio);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  void ctx.resume().catch(() => undefined);
  const samples = new Float32Array(analyser.fftSize);
  const cutter = new PauseCutter(now());
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const at = now();
    if (!cutter.level(rmsOf(samples), at)) return;
    cutter.reset(at);
    cut();
  }, LEVEL_EVERY_MS);
  return {
    reset: () => cutter.reset(now()),
    stop: () => {
      clearInterval(timer);
      source.disconnect();
      void ctx.close().catch(() => undefined);
    },
  };
};

/** A BlobEvent is an `{ data }` and more; the recorder code reads only the data, so it is typed as the narrower. */
export const makeRecorder = (stream: MediaStream, mime: string): IRecorderLike =>
  new MediaRecorder(stream, mime ? { mimeType: mime } : undefined) as unknown as IRecorderLike;
