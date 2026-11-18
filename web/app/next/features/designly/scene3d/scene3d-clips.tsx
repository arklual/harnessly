// The clips of a 3D scene (HRN-1681): a draft animation of the camera on screen, the clips made (draft and final, with where
// they came from), «Add to video», and the final render on a rented GPU — a plan with its price first, a render only after the
// person confirms it. The GPU is never rented by anything but the button in the plan.
import { useState } from 'react';
import { t } from '@/next/i18n';
import Icon from '@/next/ui/icon';
import { goTo, ROUTE } from '@/next/routes/routes';
import type { MachineId } from '@/next/protocol/v2';
import {
  clipToVideo,
  clipUrl,
  planFinal,
  requestClip,
  startFinal,
} from '@/next/features/designly/scene3d/api';
import { clock, timeOf } from '@/next/features/designly/scene3d/scene-model';
import type {
  IScene3dCam,
  IScene3dClip,
  IScene3dFinal,
  IScene3dFinalPlan,
  IScene3dMeta,
  IScene3dVideoResult,
} from '@/next/features/designly/scene3d/types';

export interface IClipsProps {
  machine: MachineId;
  id: string;
  meta: IScene3dMeta;
  clips: readonly IScene3dClip[];
  finals: readonly IScene3dFinal[];
  /** The view on screen: a camera of the scene by name, or the free view. */
  view: () => IScene3dCam | null;
  canEdit: boolean;
  onError: (message: string) => void;
}

const camLabel = (cam: IScene3dCam) => cam.n ?? t('next.scene3d.camFree');

const Clips = ({ machine, id, meta, clips, finals, view, canEdit, onError }: IClipsProps) => {
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<IScene3dFinalPlan | null>(null);
  const [agree, setAgree] = useState(false);
  const [sent, setSent] = useState<Readonly<Record<string, IScene3dVideoResult>>>({});

  const fail = (e: unknown) => onError(e instanceof Error ? e.message : String(e));
  const camBody = (): { n: string } | IScene3dCam | null => {
    const v = view();
    return v ? (v.n ? { n: v.n } : v) : null;
  };

  const draft = async () => {
    const cam = camBody();
    if (!cam || busy) return;
    setBusy(true);
    try {
      await requestClip(machine, id, cam, meta.start, meta.end);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const askPlan = async () => {
    const cam = camBody();
    if (!cam || busy) return;
    setBusy(true);
    setAgree(false);
    try {
      setPlan(await planFinal(machine, id, cam, meta.start, meta.end));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const rent = async () => {
    if (!plan || !agree || busy) return;
    setBusy(true);
    try {
      await startFinal(machine, id, plan.id);
      setPlan(null);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const toVideo = async (clip: IScene3dClip) => {
    setBusy(true);
    try {
      const res = await clipToVideo(machine, id, clip.key);
      setSent((cur) => ({ ...cur, [clip.key]: res }));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hx-scene3d__clips">
      {canEdit && (
        <div className="hx-scene3d__clipbar">
          <button
            type="button"
            className="hx-btn"
            data-variant="ghost"
            data-size="sm"
            disabled={busy}
            onClick={() => void draft()}
          >
            <Icon name="film" size="sm" />
            {t('next.scene3d.clipDraft')}
          </button>
          <button
            type="button"
            className="hx-btn"
            data-variant="ghost"
            data-size="sm"
            disabled={busy}
            onClick={() => void askPlan()}
          >
            <Icon name="rocket" size="sm" />
            {t('next.scene3d.finalPlan')}
          </button>
        </div>
      )}

      {plan && (
        <section className="hx-scene3d__plan" aria-label={t('next.scene3d.finalTitle')}>
          <h3>{t('next.scene3d.finalTitle')}</h3>
          <p>
            {t('next.scene3d.finalWhat', {
              cam: camLabel(plan.spec.cam),
              frames: plan.frames,
              seconds: plan.seconds.toFixed(1),
            })}
          </p>
          <p className="hx-scene3d__price">
            {t('next.scene3d.finalPrice', {
              rub: Math.round(plan.estimateRub).toLocaleString(),
              hours: plan.hours.toFixed(1),
            })}
          </p>
          {plan.warnings.length > 0 && <p className="hx-scene3d__warn">{plan.warnings.join(' · ')}</p>}
          {plan.dry && <pre className="hx-scene3d__error">{plan.dry}</pre>}
          <label className="hx-scene3d__agree">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            {t('next.scene3d.finalAgree', { rub: Math.round(plan.estimateRub).toLocaleString() })}
          </label>
          <div className="hx-scene3d__composerRow">
            <button
              type="button"
              className="hx-btn"
              data-variant="ghost"
              data-size="sm"
              onClick={() => setPlan(null)}
            >
              {t('next.scene3d.cancel')}
            </button>
            <button
              type="button"
              className="hx-btn"
              data-variant="primary"
              data-size="sm"
              disabled={!agree || busy}
              onClick={() => void rent()}
            >
              {t('next.scene3d.finalRent')}
            </button>
          </div>
        </section>
      )}

      {finals.map((f) => (
        <p key={f.id} className="hx-scene3d__final" data-status={f.status}>
          {t('next.scene3d.finalJob', {
            cam: camLabel(f.Plan.spec.cam),
            phase: f.status === 'building' ? f.phase : f.status,
          })}
          {f.error ? ` — ${f.error}` : ''}
        </p>
      ))}

      {clips.length === 0 && finals.length === 0 && (
        <p className="hx-scene3d__empty">{t('next.scene3d.clipsEmpty')}</p>
      )}
      <ul className="hx-scene3d__clipList">
        {clips.map((c) => {
          const put = sent[c.key];
          return (
            <li key={c.key} data-status={c.status}>
              {c.status === 'ready' ? (
                <video src={clipUrl(machine, id, c.key)} controls preload="metadata" muted playsInline />
              ) : (
                <p className="hx-scene3d__frameStatus">
                  {c.status === 'failed'
                    ? (c.error ?? t('next.scene3d.frameFailed'))
                    : t('next.scene3d.clipProgress', { done: c.done, total: c.total })}
                </p>
              )}
              <p className="hx-scene3d__framemeta">
                {c.origin.kind === 'final' ? t('next.scene3d.kindFinal') : t('next.scene3d.kindDraft')} ·{' '}
                {camLabel(c.origin.cam)} · {clock(timeOf(meta, c.origin.start))}–
                {clock(timeOf(meta, c.origin.end))}
                {c.origin.step > 1 ? ` · ${t('next.scene3d.everyNth', { n: c.origin.step })}` : ''}
                {c.origin.where ? ` · ${c.origin.where}` : ''}
              </p>
              {c.status === 'ready' && canEdit && !put && (
                <button
                  type="button"
                  className="hx-btn"
                  data-variant="ghost"
                  data-size="sm"
                  disabled={busy}
                  onClick={() => void toVideo(c)}
                >
                  <Icon name="clapperboard" size="sm" />
                  {t('next.scene3d.toVideo')}
                </button>
              )}
              {put && (
                <button
                  type="button"
                  className="hx-btn"
                  data-variant="ghost"
                  data-size="sm"
                  onClick={() => goTo({ kind: ROUTE.site, id: put.video, machine })}
                >
                  {t('next.scene3d.openVideo')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default Clips;
