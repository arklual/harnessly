// The kinds of a design, apart from the library's page so the shell names them without loading it (HRN-1471).
export const DESIGN_KIND = {
  site: 'site',
  slides: 'slides',
  video: 'video',
  ds: 'ds',
  scene3d: 'scene3d',
} as const;
export type TDesignKind = (typeof DESIGN_KIND)[keyof typeof DESIGN_KIND];
