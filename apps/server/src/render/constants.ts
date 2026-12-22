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

/**
 * §7.2 subject-aware cropping from the matte. Scores are 0 … 1 shares of the subject kept in a
 * crop; the head band is the top of the subject, where eyes and faces live.
 */
export const SUBJECT = {
  /** Matte value (0–255) counted as subject for edges and the bounding box. */
  alpha: 128,
  /** Below this share of the source, the matte is noise and cropping ignores it. */
  minMass: 0.005,
  /** Head band depth below the subject's top, as a multiple of the subject's width. */
  headDepth: 0.45,
  /** Weights inside the subject score. */
  head: 0.6,
  body: 0.4,
  /** Worst crop edge: share of it running through the subject, unless the subject already runs off that side. */
  cut: 0.6,
  /** Per crop edge: subject closer to it than `margin` (share of the crop side), scaled 0 … 1. */
  jam: 0.2,
  margin: 0.15,
  /** With Immich faces, their share of the focus score; the matte subject gets the rest. */
  faceShare: 0.6,
  /** A crop must keep this much of the head band and of each named face, … */
  minHeadKept: 0.97,
  /** … and this much of the subject, or the photo is shown whole over a blurred backdrop. */
  minBodyKept: 0.55,
} as const

/** Gap in px between two side-by-side portraits, at 1000 px canvas short side. */
export const PAIR_GAP = 8

/** Liquid-glass clock. Lengths are fractions of the digit height. */
export const GLASS = {
  /** Room around the digits for the shadow and for what the edges refract. */
  pad: 0.3,
  /** Width of the rounded edge; about half a stroke, so strokes read as rounded rods. */
  bevel: 0.1,
  /** Flat slab under the rounded edge, in bevels; thicker bends the photo further. */
  thickness: 3.2,
  smooth: 0.012,
  /** Blur of the photo in the glass: clear over a calm photo, frosted where detail would break up the digits. */
  frost: { min: 0.003, max: 0.024, busyStd: 45 },
  /** Refractive index per channel; the spread is the colour fringe. */
  index: [1.47, 1.52, 1.575],
  saturation: 1.25,
  /**
   * The face is brightened until it reaches `contrast` against the photo: first by `gain`, which
   * keeps the photo's own contrast and colour, then by mixing in the text colour.
   */
  gain: { min: 1.12, max: 2.6 },
  tint: { min: 0.06, max: 0.6 },
  contrast: 2.4,
  shadow: { none: 0.35, soft: 0.45, strong: 0.55 },
  shadowBlur: 0.04,
  shadowDrop: 0.02,
  rim: 0.006,
  rimBase: 0.4,
  rimLit: 0.9,
  rimBack: 0.75,
  /** Broad soft light and shade across the rounded edge. */
  sheen: 0.08,
  innerShade: 0.12,
  /** Unit vector pointing away from the light, on screen. */
  light: [0.6, 0.8],
} as const
