// The loop of a scene on one canvas: the worker's OffscreenCanvas (scene-worker.ts) or the page's own canvas when the
// browser has no OffscreenCanvas. It draws at the screen's rate (requestAnimationFrame; a timer of ~60 Hz where a
// worker has none), stops while the page is hidden or the person asked for less motion (one still frame then), and
// starts its scene anew on a resize or a change of the look.
import { SCENE_SCALE, makeScene, type IScene } from '@/next/features/looks/scenes';
import type { ISceneColors } from '@/next/features/looks/tokens';
import type { TScene } from '@/next/features/looks/types';

export interface ISceneSpec {
  scene: TScene;
  colors: ISceneColors;
  /** 0–1. */
  speed: number;
}

export interface ISceneSize {
  /** CSS pixels. */
  w: number;
  h: number;
  dpr: number;
}

type TCanvas = OffscreenCanvas | HTMLCanvasElement;
type TCtx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

type TRaf = (fn: (now: number) => void) => number;

const rafOf = (): { raf: TRaf; cancel: (id: number) => void } => {
  const g = globalThis as unknown as {
    requestAnimationFrame?: TRaf;
    cancelAnimationFrame?: (id: number) => void;
  };
  if (typeof g.requestAnimationFrame === 'function' && typeof g.cancelAnimationFrame === 'function')
    return { raf: g.requestAnimationFrame.bind(globalThis), cancel: g.cancelAnimationFrame.bind(globalThis) };
  return {
    raf: (fn) => setTimeout(() => fn(performance.now()), 16) as unknown as number,
    cancel: (id) => clearTimeout(id),
  };
};

export class SceneRunner {
  private ctx: TCtx | null;
  private scene: IScene | null = null;
  private spec: ISceneSpec | null = null;
  private size: ISceneSize = { w: 0, h: 0, dpr: 1 };
  private frameId: number | null = null;
  private start = 0;
  private last = 0;
  private running = false;
  private still = false;
  private readonly loop = rafOf();

  constructor(private readonly canvas: TCanvas) {
    this.ctx = canvas.getContext('2d', { alpha: false }) as TCtx | null;
  }

  set(spec: ISceneSpec | null, size: ISceneSize): void {
    this.spec = spec;
    this.size = size;
    this.rebuild();
  }

  /** Runs (true) or holds on its last frame (false): the page is hidden. */
  play(on: boolean, still: boolean): void {
    this.still = still;
    if (on && !still) this.resume();
    else this.pause();
    if (still) this.drawOnce();
  }

  private rebuild(): void {
    const { ctx, spec } = this;
    if (!ctx || !spec || this.size.w < 1 || this.size.h < 1) {
      this.scene = null;
      return;
    }
    const scale = Math.min(1.5, this.size.dpr) * SCENE_SCALE[spec.scene];
    const w = Math.max(1, Math.round(this.size.w * scale));
    const h = Math.max(1, Math.round(this.size.h * scale));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.scene = makeScene(spec.scene, this.size.w, this.size.h, spec.colors, spec.speed);
    this.drawOnce();
  }

  private drawOnce(): void {
    if (!this.ctx || !this.scene) return;
    this.scene.frame(this.ctx, this.last / 1000, 0);
  }

  private resume(): void {
    if (this.running || !this.scene || this.scene.still) return;
    this.running = true;
    const tick = (now: number) => {
      if (!this.running) return;
      if (this.start === 0) this.start = now - this.last;
      const t = now - this.start;
      const dt = Math.min(0.05, Math.max(0, (t - this.last) / 1000));
      this.last = t;
      if (this.ctx && this.scene) this.scene.frame(this.ctx, t / 1000, dt);
      this.frameId = this.loop.raf(tick);
    };
    this.frameId = this.loop.raf(tick);
  }

  private pause(): void {
    this.running = false;
    this.start = 0;
    if (this.frameId !== null) this.loop.cancel(this.frameId);
    this.frameId = null;
  }

  stop(): void {
    this.pause();
    this.scene = null;
  }
}
