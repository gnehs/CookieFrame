/** Tunable thresholds. Every value marked 待調 in SPEC §7.2 / §8.2 lives here. */

/** §7.2: below this kept-area fraction the photo is shown whole over a blurred backdrop. */
export const MIN_CROP_KEEP = 0.45
/** §7.2: never upscale the source more than this; beyond it, shrink and pad with blur. */
export const MAX_UPSCALE = 1.5

/** §8.2 occlusion gates. Fractions are of clock glyph pixels unless noted. */
export const OCCLUSION = {
  /** Subject share of the whole canvas. */
  subjectMin: 0.02,
  subjectMax: 0.7,
  /** Clock glyph pixels covered by the subject, overall. */
  overallMin: 0.04,
  overallMax: 0.35,
  /** Any one digit covered. */
  perGlyphMax: 0.55,
  /** Upper half of any one digit covered. */
  glyphTopHalfMax: 0.35,
  /** Share of the overlap that is semi-transparent matte (hair, blur). */
  semiTransparentMax: 0.25,
  /** Matte value (0–255) counted as "subject". */
  subjectAlpha: 128,
  /** Matte band treated as semi-transparent. */
  semiLow: 26,
  semiHigh: 230,
  /** Glyph alpha counted as "ink". */
  glyphAlpha: 128,
  /** Segments smaller than this share of the largest are punctuation (the colon) and skip per-digit rules. */
  punctuationRatio: 0.35,
} as const

/** Contrast probe: WCAG-style ratio between text and the pixels under it. */
export const CONTRAST = {
  /** At or above: plain text with a hairline shadow. */
  plain: 4.5,
  /** At or above: soft shadow; below: strong shadow plus gradient scrim. */
  soft: 3,
  /** Luma standard deviation (0–1) under text above which the background counts as busy (one step up). */
  busyStd: 0.16,
} as const

/** Subject cut-out edges (§17): matte feather and colour decontamination. */
export const MATTE_EDGE = {
  /** Gaussian sigma (px at output size) applied to the matte before use. */
  featherSigma: 0.6,
  /** Blur radius used to estimate pure foreground / background colours near edges. */
  colourSigma: 6,
  /** Matte at or above this is solid foreground for the colour estimate. */
  solid: 242,
  /** Matte at or below this is pure background for the colour estimate. */
  clear: 13,
} as const

/** Sharpen sigma per calibration setting, applied after the photo is resized. */
export const SHARPEN_SIGMA = { none: 0, light: 0.5, medium: 0.9 } as const

/** Blurred backdrop for contained photos. */
export const BACKDROP = { downscale: 24, blurSigma: 6, brightness: 0.55 } as const

/** Layout scoring weights (§8.3). */
export const LAYOUT_WEIGHTS = {
  focus: 4,
  occlusionPass: 2,
  occlusionSweetSpot: 0.6,
  /** Overall occlusion the scorer aims for inside the allowed band. */
  sweetSpot: 0.15,
  kept: 0.6,
  faceUnderClock: 3,
  /** Share of sample clock faces that must pass §8.2 for the layout to allow occlusion at all. */
  minPassRate: 0.6,
  /** Penalty per unit of horizontal face offset from the crop centre (0 … 0.5). */
  faceOffCentre: 0.5,
} as const

/** Gap in px between two side-by-side portraits, at 1000 px canvas short side. */
export const PAIR_GAP = 8
