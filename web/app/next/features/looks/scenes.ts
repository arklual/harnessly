// The animated backgrounds of a look, drawn on a 2D canvas: in a worker on an OffscreenCanvas where the browser has
// it (scene-worker.ts), else on the page's own thread (backdrop.tsx). Each scene keeps its state in plain arrays, draws
// only shapes (no text measuring, no layout, no DOM) and takes the frame's time step, so it runs at the screen's rate.
// `scale` is the canvas' pixels per CSS pixel: soft scenes (aurora, lava) are drawn small and scaled up by CSS.
import type { ISceneColors } from '@/next/features/looks/tokens';
import type { TScene } from '@/next/features/looks/types';

type TCtx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface IScene {
  /** Draws one frame: `t` seconds since the start, `dt` since the last frame (capped), `speed` 0.25–2. */
  frame: (ctx: TCtx, t: number, dt: number) => void;
  /** A scene that does not move (paper) is drawn once. */
  still?: boolean;
}

/** How small a scene is drawn, of the CSS size (the device's pixels are capped at 1.5 before). */
export const SCENE_SCALE: Record<TScene, number> = {
  matrix: 1,
  stars: 1,
  aurora: 0.25,
  rain: 1,
  synthwave: 0.75,
  twinkle: 1,
  paper: 1,
  lava: 0.2,
  snow: 1,
  topo: 0.75,
};

/** A small seeded random, so a scene looks the same on every device and after a resize. */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

const GLYPHS = '0123456789ABCDEFXYZ<>/{}[]=+*#$%&@:;|~';

const matrix = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const r = rng(7);
  const size = 16;
  const cols = Math.ceil(w / size);
  const heads = Array.from({ length: cols }, () => r() * h);
  const rates = Array.from({ length: cols }, () => (40 + r() * 90) * speed);
  const glyph = (i: number, row: number) => GLYPHS[(i * 31 + row * 7) % GLYPHS.length];
  const trail = 18;
  return {
    frame: (ctx, t, dt) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.font = `${size - 2}px ui-monospace, monospace`;
      ctx.textBaseline = 'top';
      for (let i = 0; i < cols; i++) {
        heads[i] += rates[i] * dt;
        if (heads[i] - trail * size > h) heads[i] = -r() * h * 0.5;
        const headRow = Math.floor(heads[i] / size);
        const flicker = Math.floor(t * 8 + i) % 5;
        for (let k = 0; k < trail; k++) {
          const row = headRow - k;
          if (row < 0 || row * size > h) continue;
          ctx.globalAlpha = k === 0 ? 0.9 : (1 - k / trail) * 0.45;
          ctx.fillStyle = k === 0 ? c.ink : c.hues[i % c.hues.length];
          ctx.fillText(glyph(i, row + (k === 2 ? flicker : 0)), i * size, row * size);
        }
      }
      ctx.globalAlpha = 1;
    },
  };
};

const stars = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const r = rng(11);
  const n = Math.min(420, Math.round((w * h) / 4200));
  const xs = Float32Array.from({ length: n }, () => r() * w);
  const ys = Float32Array.from({ length: n }, () => r() * h);
  const zs = Float32Array.from({ length: n }, () => 0.2 + r() * 0.8);
  const ph = Float32Array.from({ length: n }, () => r() * 6.28);
  return {
    frame: (ctx, t, dt) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < n; i++) {
        xs[i] -= zs[i] * 6 * speed * dt;
        if (xs[i] < 0) xs[i] += w;
        ctx.globalAlpha = (0.35 + 0.65 * zs[i]) * (0.6 + 0.4 * Math.sin(t * 2 * speed + ph[i]));
        ctx.fillStyle = i % 9 === 0 ? c.hues[i % c.hues.length] : c.ink;
        const s = zs[i] > 0.85 ? 2 : 1.2;
        ctx.fillRect(xs[i], ys[i], s, s);
      }
      ctx.globalAlpha = 1;
    },
  };
};

const aurora = (w: number, h: number, c: ISceneColors, speed: number): IScene => ({
  frame: (ctx, t) => {
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = c.mode === 'dark' ? 'lighter' : 'source-over';
    const bands = Math.max(3, c.hues.length);
    for (let b = 0; b < bands; b++) {
      const color = c.hues[b % c.hues.length];
      ctx.globalAlpha = c.mode === 'dark' ? 0.32 : 0.22;
      ctx.fillStyle = color;
      ctx.beginPath();
      const base = h * (0.25 + b * 0.14);
      const amp = h * 0.08;
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += Math.max(2, w / 48)) {
        const y =
          base +
          Math.sin(x / (w * 0.22) + t * 0.35 * speed + b * 1.7) * amp +
          Math.sin(x / (w * 0.09) - t * 0.6 * speed + b) * amp * 0.35;
        ctx.lineTo(x, y);
      }
      for (let x = w; x >= 0; x -= Math.max(2, w / 48)) {
        const y = base + h * 0.16 + Math.sin(x / (w * 0.3) + t * 0.25 * speed + b) * amp * 0.6;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  },
});

const rain = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const r = rng(23);
  const n = Math.min(260, Math.round((w * h) / 7000));
  const xs = Float32Array.from({ length: n }, () => r() * w);
  const ys = Float32Array.from({ length: n }, () => r() * h);
  const vs = Float32Array.from({ length: n }, () => 500 + r() * 500);
  const beads = Array.from({ length: Math.round(n / 3) }, () => [r() * w, r() * h, 1 + r() * 2.5] as const);
  return {
    frame: (ctx, _t, dt) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = c.hues[0];
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        ys[i] += vs[i] * speed * dt;
        xs[i] += 40 * speed * dt;
        if (ys[i] > h) {
          ys[i] = -20;
          xs[i] = r() * w;
        }
        if (xs[i] > w) xs[i] -= w;
        ctx.moveTo(xs[i], ys[i]);
        ctx.lineTo(xs[i] - 3, ys[i] - 18);
      }
      ctx.stroke();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = c.ink;
      for (const [x, y, s] of beads) {
        ctx.beginPath();
        ctx.arc(x, y, s, 0, 6.283);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
};

const synthwave = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const horizon = h * 0.55;
  return {
    frame: (ctx, t) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      // The sun: a disc in the first hue with slits.
      const sunR = Math.min(w, h) * 0.16;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = c.hues[0];
      ctx.beginPath();
      ctx.arc(w / 2, horizon - sunR * 0.35, sunR, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = c.bg;
      for (let i = 1; i < 6; i++)
        ctx.fillRect(w / 2 - sunR, horizon - sunR * 0.35 - i * sunR * 0.13, sunR * 2, i * 0.9);
      // The grid running to the horizon.
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = c.hues[1 % c.hues.length];
      ctx.lineWidth = 1;
      ctx.beginPath();
      const rows = 14;
      const shift = (t * 0.35 * speed) % 1;
      for (let i = 0; i < rows; i++) {
        const k = (i + shift) / rows;
        const y = horizon + (h - horizon) * k * k;
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      for (let i = -12; i <= 12; i++) {
        ctx.moveTo(w / 2 + i * (w / 60), horizon);
        ctx.lineTo(w / 2 + i * (w / 7), h);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    },
  };
};

const twinkle = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const gap = 28;
  const cols = Math.ceil(w / gap);
  const rows = Math.ceil(h / gap);
  const r = rng(5);
  const ph = Float32Array.from({ length: cols * rows }, () => r() * 6.28);
  const rate = Float32Array.from({ length: cols * rows }, () => 0.4 + r() * 1.4);
  return {
    frame: (ctx, t) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const v = Math.sin(t * rate[i] * speed + ph[i]);
          ctx.globalAlpha = 0.1 + 0.5 * Math.max(0, v) ** 3;
          ctx.fillStyle = v > 0.9 ? c.hues[i % c.hues.length] : c.ink;
          ctx.fillRect(x * gap + gap / 2, y * gap + gap / 2, 2, 2);
        }
      ctx.globalAlpha = 1;
    },
  };
};

const paper = (w: number, h: number, c: ISceneColors): IScene => ({
  still: true,
  frame: (ctx) => {
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    const r = rng(3);
    // Fibres and a faint ruling: the grain of a sheet.
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 0.5;
    ctx.globalAlpha = 0.035;
    ctx.beginPath();
    for (let i = 0; i < (w * h) / 900; i++) {
      const x = r() * w;
      const y = r() * h;
      ctx.moveTo(x, y);
      ctx.lineTo(x + (r() - 0.5) * 14, y + (r() - 0.5) * 4);
    }
    ctx.stroke();
    ctx.globalAlpha = 0.05;
    ctx.strokeStyle = c.hues[0];
    ctx.beginPath();
    for (let y = 32; y < h; y += 32) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  },
});

const lava = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const r = rng(17);
  const n = 7;
  const blobs = Array.from({ length: n }, (_, i) => ({
    x: r(),
    y: r(),
    rad: 0.18 + r() * 0.16,
    sx: 0.05 + r() * 0.08,
    sy: 0.04 + r() * 0.07,
    i,
  }));
  return {
    frame: (ctx, t) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = c.mode === 'dark' ? 'lighter' : 'source-over';
      for (const b of blobs) {
        const x = (0.5 + 0.42 * Math.sin(t * b.sx * speed * 3 + b.i)) * w;
        const y = (0.5 + 0.42 * Math.cos(t * b.sy * speed * 3 + b.i * 2)) * h;
        const rad = b.rad * Math.max(w, h);
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, c.hues[b.i % c.hues.length]);
        g.addColorStop(1, 'transparent');
        ctx.globalAlpha = c.mode === 'dark' ? 0.5 : 0.35;
        ctx.fillStyle = g;
        ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    },
  };
};

const snow = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const r = rng(29);
  const n = Math.min(300, Math.round((w * h) / 5000));
  const xs = Float32Array.from({ length: n }, () => r() * w);
  const ys = Float32Array.from({ length: n }, () => r() * h);
  const zs = Float32Array.from({ length: n }, () => 0.3 + r() * 0.7);
  return {
    frame: (ctx, t, dt) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = c.mode === 'dark' ? c.ink : c.hues[0];
      for (let i = 0; i < n; i++) {
        ys[i] += zs[i] * 40 * speed * dt;
        xs[i] += Math.sin(t * 0.8 + i) * 12 * zs[i] * dt;
        if (ys[i] > h) {
          ys[i] = -4;
          xs[i] = r() * w;
        }
        ctx.globalAlpha = 0.25 + 0.5 * zs[i];
        const s = 1 + zs[i] * 2.2;
        ctx.fillRect(xs[i], ys[i], s, s);
      }
      ctx.globalAlpha = 1;
    },
  };
};

const topo = (w: number, h: number, c: ISceneColors, speed: number): IScene => {
  const centres = [
    [0.2, 0.3],
    [0.75, 0.65],
    [0.55, 0.15],
  ] as const;
  return {
    frame: (ctx, t) => {
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.lineWidth = 1;
      ctx.globalAlpha = c.mode === 'dark' ? 0.22 : 0.18;
      centres.forEach(([cx, cy], k) => {
        ctx.strokeStyle = c.hues[k % c.hues.length];
        ctx.beginPath();
        for (let ring = 1; ring < 14; ring++) {
          const base = ring * Math.max(w, h) * 0.035;
          for (let a = 0; a <= 64; a++) {
            const ang = (a / 64) * 6.283;
            const wob =
              1 +
              0.12 * Math.sin(ang * 3 + ring * 0.6 + t * 0.15 * speed + k) +
              0.06 * Math.sin(ang * 5 - t * 0.1 * speed);
            const x = cx * w + Math.cos(ang) * base * wob;
            const y = cy * h + Math.sin(ang) * base * wob * 0.8;
            if (a === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    },
  };
};

const MAKERS: Record<TScene, (w: number, h: number, c: ISceneColors, speed: number) => IScene> = {
  matrix,
  stars,
  aurora,
  rain,
  synthwave,
  twinkle,
  paper,
  lava,
  snow,
  topo,
};

/** A scene for a canvas of w × h (in the canvas' own units: the context is scaled to CSS pixels by the caller). */
export const makeScene = (
  name: TScene,
  w: number,
  h: number,
  colors: ISceneColors,
  speed01: number,
): IScene => MAKERS[name](w, h, colors, 0.25 + speed01 * 1.75);
