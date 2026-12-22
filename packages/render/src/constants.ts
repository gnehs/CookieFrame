/** Tunable thresholds. Every value marked 待調 in SPEC §7.2 / §8.2 lives here. */

/** §7.2: below this kept-area fraction the photo is shown whole over a blurred backdrop. */
export const MIN_CROP_KEEP = 0.45
/** §7.2: never upscale the source more than this; beyond it, shrink and pad with blur. */
export const MAX_UPSCALE = 1.5
/** §7.2: crop sizes tried, as shares of the largest crop that fits the photo. */
export const CROP_ZOOMS = [1, 0.85, 0.72] as const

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
  /** Preference for a centred glass clock, which fits its height to the photo instead of moving aside. */
  glassCentred: 0.7,
  faceUnderClock: 3,
  /** Per share of the clock lying on the subject. */
  subjectUnderClock: 1,
  /** Per share of the subject's head under a clock that is always on top; steep, so it hardly touches the hair. */
  headUnderClock: 24,
  /** The same for the bubble clock, whose place is beside the subject rather than behind. */
  subjectUnderBubble: 6,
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
  /** Head closer than `headroom` (share of the crop's height) to the top edge, scaled 0 … 1. Outweighs keeping more of the body. */
  tight: 0.7,
  headroom: 0.09,
  /** With Immich faces, their share of the focus score; the matte subject gets the rest. */
  faceShare: 0.6,
  /** A crop must keep this much of the head band and of each named face, … */
  minHeadKept: 0.97,
  /** … and this much of the subject, or the photo is shown whole over a blurred backdrop. */
  minBodyKept: 0.55,
} as const

/** A subject wider than this share of the picture's top edge looks like more photo, not like someone stepping out. */
export const POP_OUT_MAX_WIDTH = 0.55

/** Gap in px between two side-by-side portraits, at 1000 px canvas short side. */
export const PAIR_GAP = 8

/** Shape of the glass clock's digits. Fractions of the digit width unless noted. */
export const TUBE = {
  stroke: 0.12,
  gap: 0.27,
  /** Colon dot diameter, in strokes, and where the dots sit, in digit heights. */
  dot: 1.6,
  dots: [0.305, 0.76],
  /** Height of the round top and bottom. */
  bend: 0.6,
  /** Superellipse exponent of the curves; 2 is an ellipse. */
  squareness: 2.25,
  /** How much of one digit's box, and of all, the subject may hide when choosing the height. */
  coveredDigit: 0.36,
  coveredAll: 0.17,
  /** Height between the smallest and largest when there is no matte to fit to. */
  withoutMatte: 0.35,
} as const

/** Glass material. Lengths are fractions of the tube's thickness, with px floors for thin tubes. */
export const GLASS = {
  /** Outside the tube that gets the dark outline and shadow. */
  reach: 1.1,
  /** White over the photo in the middle of the tube, and at its edge. */
  milk: 0.22,
  milkEdge: 0.3,
  /** On bright photos the milk grows, up to `milkMax`, until the face reaches `contrast`. */
  milkMax: 0.5,
  contrast: 1.6,
  /** Zone along the edge that bends the photo, and how far inwards it looks. */
  bendZone: 0.42,
  bendReach: 5,
  /** Extra reach per colour channel: a faint fringe. */
  dispersion: [0.94, 1, 1.07],
  rim: 0.075,
  rimMinPx: 0.9,
  /** Rim brightness on edges facing sideways, and on those facing up or down. */
  rimSide: 0.95,
  rimFlat: 0.2,
  /** Dark line hugging the outside, and the soft shadow past it, by how hard the photo fights the text. */
  outline: { none: 0.3, soft: 0.36, strong: 0.42 },
  shadow: { none: 0.04, soft: 0.1, strong: 0.16 },
} as const

/**
 * The notification card. Lengths are shares of its corner radius. `clear`, `middle` and `frosted` are the
 * looks at the ends and the middle of the clarity setting.
 */
export const CARD_GLASS = {
  /** Bevel along the edge that bends the photo, and how far inwards it looks. */
  bevel: 0.62,
  bend: 1.1,
  rim: 0.032,
  /** Rim brightness all round, and what the corners facing the light and away from it add. */
  rimFlat: 0.2,
  rimLit: 0.6,
  shadowBlur: 0.45,
  shadow: 0.26,
  outline: 0.16,
  /** Grey mixed into the photo, and by how much. */
  tint: [40, 41, 46],
  clear: { blur: 0, mix: 0, saturate: 1.15, veil: 0.07 },
  middle: { blur: 0.32, mix: 0.3, saturate: 1.5, veil: 0.05 },
  frosted: { blur: 0.75, mix: 0.62, saturate: 1.5, veil: 0.03 },
  /** The photo is darkened until the message has this contrast on all but its brightest few per cent. */
  contrast: 4.5,
  bright: 0.96,
} as const

/** What the ends of the clarity setting do to any glass; its own numbers are the middle. */
export const CLARITY = {
  /** Share of its tint that fully transparent glass keeps in the middle; the edge keeps all of it, to be seen by. */
  clearMilk: 0.15,
  /** Least tint of matt glass, how far that may grow over a bright photo, and its blur in shares of the thickness. */
  frostedMilk: 0.52,
  frostedMilkMax: 0.72,
  frostedBlur: 0.45,
} as const

/** Shape and material of the bubble clock. Lengths are shares of its height. */
export const BUBBLE = {
  pen: 0.215,
  /** Superellipse exponent of the bowls; 2 is an ellipse. */
  squareness: 2.15,
  /** Digit height within the clock's; the rest is room to move. */
  digit: 0.92,
  /** Degrees a digit turns, and how far it moves up or down, both picked at random within these. */
  leanMin: 4,
  leanMax: 11,
  drift: 0.055,
  /** How deep neighbours reach into each other; the pair around the colon hardly touches. */
  overlap: 0.115,
  colonOverlap: -0.015,
  dot: 0.122,
  dots: [
    { x: 0.006, y: 0.275 },
    { x: -0.006, y: 0.725 },
  ],
  /** Blur of what is behind the dots, and white over it. */
  frost: 0.045,
  milk: 0.72,
  shadowBlur: 0.035,
  shadow: { none: 0.16, soft: 0.26, strong: 0.38 },
} as const

/** Colours of the bubble clock, in OKLCH. */
export const BUBBLE_COLOUR = {
  /** Chroma below which a pixel has no colour to speak of. */
  dull: 0.025,
  /** A hue needs this share of the photo's colourfulness to be chosen. */
  minShare: 0.06,
  /** Weight of standing out from the hue behind the clock, against being common in the photo. */
  contrast: 0.9,
  vivid: 1.5,
  minChroma: 0.055,
  maxChroma: 0.17,
  greyHue: 4.4,
  greyChroma: 0.025,
  /** Lightness behind the clock above which the digits go dark. */
  brightBehind: 0.66,
  onBright: 0.45,
  onDark: 0.58,
  onDarkMax: 0.69,
  lift: 0.17,
  step: 0.13,
  /** Glass: how much standing out in hue counts, and the lightness of its two tones. */
  glassContrast: 1.3,
  glassOnBright: [0.48, 0.58],
  glassOnDark: [0.78, 0.9],
} as const

/** The bubble clock in glass: nearly clear in the middle, with the photo's colour gathered along the edge. */
export const BUBBLE_GLASS = {
  digits: { milk: 0.07, milkEdge: 0.56, milkMax: 0.24, contrast: 1.4, bendZone: 0.4, bendReach: 1.5, rim: 0.05 },
  dots: { milk: 0.34, milkEdge: 0.5, milkMax: 0.34, contrast: 1, bendZone: 0.4, bendReach: 0.4, rim: 0.05 },
  /** Without any colour. */
  clear: { milk: 0.06, milkEdge: 0.3, milkMax: 0.22, contrast: 1.4, bendZone: 0.4, bendReach: 1.5, rim: 0.05 },
  clearOutline: 0.3,
  outline: 0.28,
  outlineWidth: 0.07,
} as const

/** Coloured parts are cloudier than the clouds, or a dark photo would turn the sun brown. */
const TINTED = { milk: 0.62, milkEdge: 0.86, milkMax: 0.76, contrast: 1.5, bendZone: 0.45, bendReach: 1.2, rim: 0.07 } as const
const CLOUDY = { ...TINTED, milk: 0.36, milkEdge: 0.68, milkMax: 0.62, bendReach: 0.7 } as const

/** Weather symbols, in glass (`tint`) or in flat colour (`flat`). Lengths are shares of the symbol's height. */
export const WEATHER_ICON = {
  /** `thick` is how deep a body of this glass looks, which sets the width of its edge. */
  materials: {
    sun: { tint: [255, 186, 40], flat: [255, 194, 51], thick: 0.2, frost: 0, glass: TINTED },
    moon: { tint: [255, 222, 140], flat: [255, 224, 138], thick: 0.2, frost: 0, glass: TINTED },
    cloud: { tint: [255, 255, 255], flat: [255, 255, 255], thick: 0.24, frost: 0.022, glass: CLOUDY },
    far: { tint: [196, 207, 224], flat: [176, 190, 211], thick: 0.18, frost: 0.022, glass: CLOUDY },
    rain: { tint: [96, 172, 255], flat: [92, 172, 255], thick: 0.1, frost: 0, glass: TINTED },
    snow: { tint: [255, 255, 255], flat: [255, 255, 255], thick: 0.06, frost: 0, glass: TINTED },
    bolt: { tint: [255, 196, 36], flat: [255, 194, 51], thick: 0.12, frost: 0, glass: TINTED },
    fog: { tint: [255, 255, 255], flat: [214, 222, 234], thick: 0.1, frost: 0.022, glass: CLOUDY },
  },
  outlineWidth: 0.012,
  /** The dark line round a pane, over the panes behind it and over the photo. */
  between: 0.3,
  around: 0.25,
  shadowBlur: 0.035,
  shadow: { none: 0.2, soft: 0.3, strong: 0.42 },
} as const
