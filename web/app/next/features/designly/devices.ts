// What the open design is looked at on: the window itself («Резина»), an exact size, or a device in its case. The
// viewport is the page's CSS size; the box is what is drawn and `fit` scales it into the area so all of it shows.

export interface IDevice {
  id: string;
  icon: string;
  /** The case of Devices.css and its colour; none for a bare size. */
  cls?: string;
  color?: string;
  vw?: number;
  vh?: number;
  /** The case and its screen in pixels of the case. */
  fw?: number;
  fh?: number;
  sw?: number;
  sh?: number;
}

export const DEVICES: readonly IDevice[] = [
  { id: 'fill', icon: 'monitor' },
  { id: 'bare', icon: 'smartphone', vw: 393, vh: 852 },
  {
    id: 'ip14',
    icon: 'smartphone',
    vw: 390,
    vh: 844,
    cls: 'device-iphone-14',
    color: '',
    fw: 428,
    fh: 868,
    sw: 390,
    sh: 830,
  },
  {
    id: 'ip15',
    icon: 'smartphone',
    vw: 393,
    vh: 852,
    cls: 'device-iphone-14-pro',
    color: 'device-black',
    fw: 428,
    fh: 868,
    sw: 390,
    sh: 830,
  },
  {
    id: 'ip16',
    icon: 'smartphone',
    vw: 402,
    vh: 874,
    cls: 'device-iphone-14-pro',
    color: 'device-silver',
    fw: 428,
    fh: 868,
    sw: 390,
    sh: 830,
  },
  {
    id: 'px7',
    icon: 'smartphone',
    vw: 412,
    vh: 915,
    cls: 'device-google-pixel-6-pro',
    color: 'device-black',
    fw: 404,
    fh: 862,
    sw: 376,
    sh: 816,
  },
  {
    id: 's24',
    icon: 'smartphone',
    vw: 360,
    vh: 780,
    cls: 'device-google-pixel-6-pro',
    color: 'device-black',
    fw: 404,
    fh: 862,
    sw: 376,
    sh: 816,
  },
  {
    id: 'ipad',
    icon: 'tablet',
    vw: 834,
    vh: 1194,
    cls: 'device-ipad-pro',
    color: 'device-spacegray',
    fw: 560,
    fh: 778,
    sw: 506,
    sh: 724,
  },
  { id: 'lap', icon: 'laptop', vw: 1280, vh: 800 },
  { id: 'fhd', icon: 'monitor', vw: 1920, vh: 1080 },
];

export const deviceOf = (id: string): IDevice => DEVICES.find((d) => d.id === id) ?? DEVICES[0];

export interface ISize {
  w: number;
  h: number;
}

export const VP_KIND = { fill: 'fill', size: 'size', frame: 'frame' } as const;
export type TVpKind = (typeof VP_KIND)[keyof typeof VP_KIND];

export interface IViewport {
  kind: TVpKind;
  rot: boolean;
  /** The page's CSS viewport. */
  vw: number;
  vh: number;
  /** The CSS height of the screen in a case (the page is scaled by k into it). */
  cvh: number;
  /** The drawn box before fit. */
  bw: number;
  bh: number;
  fit: number;
  k: number;
}

const PAD = 48;
/** Under the field a device does not stand: the field (island, notes) takes this much of the area's bottom. */
export const PAD_UNDER_FIELD = 120;
export const padBottomOf = (field: boolean) => (field ? PAD_UNDER_FIELD : PAD);

/** The viewport for a device in an area; `size` is the person's own size of «Резина», `rot` turns a device. */
export const viewportOf = (
  device: IDevice,
  area: ISize,
  size: ISize | null,
  rot: boolean,
  padBottom = PAD,
): IViewport => {
  if (device.id === 'fill' && !size) {
    return {
      kind: VP_KIND.fill,
      rot: false,
      vw: area.w,
      vh: area.h,
      cvh: area.h,
      bw: area.w,
      bh: area.h,
      fit: 1,
      k: 1,
    };
  }
  const custom = device.id === 'fill';
  const turned = !custom && rot;
  const base: ISize = custom && size ? size : { w: device.vw ?? area.w, h: device.vh ?? area.h };
  const vw = turned ? base.h : base.w;
  const vh = turned ? base.w : base.h;
  const fitOf = (w: number, h: number) => Math.min(1, (area.w - PAD) / w, (area.h - padBottom) / h);
  if (!device.cls || !device.fw || !device.fh || !device.sw || !device.sh) {
    return { kind: VP_KIND.size, rot: false, vw, vh, cvh: vh, bw: vw, bh: vh, fit: fitOf(vw, vh), k: 1 };
  }
  // In a case the screen is fixed: the page of width vw is scaled into it, its height is what fits.
  const k = (turned ? device.sh : device.sw) / vw;
  const cvh = Math.round((turned ? device.sw : device.sh) / k);
  const bw = turned ? device.fh : device.fw;
  const bh = turned ? device.fw : device.fh;
  return { kind: VP_KIND.frame, rot: turned, vw, vh, cvh, bw, bh, fit: fitOf(bw, bh), k };
};

/** The custom properties the viewport's CSS reads (--bw, --vw, --k, --fit and the case's sizes). */
export const viewportVars = (vp: IViewport, device: IDevice): Record<string, string> => {
  const vars: Record<string, string> = {
    '--bw': `${vp.bw}px`,
    '--bh': `${vp.bh}px`,
    '--vw': `${vp.vw}px`,
    '--vh': `${vp.cvh}px`,
    '--k': vp.k.toFixed(4),
    '--fit': vp.fit.toFixed(4),
  };
  if (vp.kind === VP_KIND.frame && device.fw && device.fh && device.sw && device.sh) {
    vars['--dw'] = `${device.fw}px`;
    vars['--dh'] = `${device.fh}px`;
    vars['--sw'] = `${device.sw}px`;
    vars['--sh'] = `${device.sh}px`;
  }
  return vars;
};
