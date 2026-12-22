import type {
  CalendarEvent,
  ClockAnchor,
  PhotoMeta,
  PixelSize,
  ThemeId,
  ThemeOptions,
  WeatherInfo,
} from '@cookieframe/shared'
import type { ActiveNotification } from '@cookieframe/shared'
import type { ReactElement } from 'react'

/** Raw, straight-alpha RGBA pixels; Takumi draws these as an `<img>` source without decoding. */
export interface RgbaImage {
  width: number
  height: number
  data: Uint8Array
}

/** Pixel rectangle on the design canvas. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * How hard text must fight the pixels under it. The pipeline measures this from a probe render,
 * so themes only map it to shadow and scrim strength.
 */
export type Emphasis = 'none' | 'soft' | 'strong'

export interface ThemeProps {
  /** Design canvas size (already swapped for 90/270 rotation). */
  size: PixelSize
  now: Date
  timeZone: string
  options: ThemeOptions
  /** Photo pixels already cropped and scaled to `photoRect`; null when there is no photo. */
  photo: RgbaImage | null
  meta: PhotoMeta | null
  /** The right-hand photo when two portraits share the screen; `meta` is then the left one. */
  pairedMeta: PhotoMeta | null
  photoRect: Rect | null
  /** The part of the subject above `photoRect`, cut out, when it rises out of the picture. */
  popOut: { photo: RgbaImage; rect: Rect } | null
  clockAnchor: ClockAnchor
  /** True when the behind-subject layer is drawn above the subject this minute. */
  textOnTop: boolean
  emphasis: { behind: Emphasis; front: Emphasis }
  weather: WeatherInfo | null
  events: CalendarEvent[]
  notification: ActiveNotification | null
}

/** A clock the pipeline draws itself, as glass whose height follows the photo. */
export interface GlassClock {
  /** Digits and colons only. */
  text: string
  /** Room for the clock; the digits start at its `edge` and grow towards the other one. */
  rect: Rect
  align: 'left' | 'center' | 'right'
  edge: 'top' | 'bottom'
  digitWidth: number
  height: { min: number; max: number }
  color: string
}

/** A clock the pipeline draws itself, as fat overlapping digits in the photo's colours. */
export interface BubbleClock {
  /** Digits and one colon. */
  text: string
  /** The clock stands in the corner of this given by `edge` and `align`. */
  rect: Rect
  align: 'left' | 'right'
  edge: 'top' | 'bottom'
  height: number
  /** Coloured glass instead of solid colour. */
  glass: boolean
  /** A colour to build the digits' tones from; `photo` takes one from the photo. */
  color: string
}

export type WeatherKind =
  | 'clear-day'
  | 'clear-night'
  | 'fair-day'
  | 'fair-night'
  | 'partly-day'
  | 'partly-night'
  | 'overcast'
  | 'drizzle'
  | 'rain'
  | 'thunder'
  | 'snow'
  | 'fog'

/** A weather symbol the pipeline draws itself, over everything the theme draws. */
export interface WeatherIcon {
  kind: WeatherKind
  /** Glass bending what is behind it, instead of flat colour. */
  glass: boolean
  /** A square. */
  rect: Rect
}

/** Where a notification's card goes; its height follows its text. */
export interface NotificationPlace {
  x: number
  w: number
  /** The edge of the canvas that `offset` counts from. */
  edge: 'top' | 'bottom'
  offset: number
  /** Dark and opaque instead of glass. */
  dim?: boolean
}

export type ThemeNode = ReactElement | null

export interface Theme {
  id: ThemeId
  /** Whether the theme puts text behind the subject; without a matte that text goes on top. */
  needsMatte: boolean
  /** The clock stands beside the subject and is never covered by it. Needs `clockAnchors` to choose from. */
  besideSubject?: boolean
  /** Where the clock may go, for the layout to choose from; empty when the theme places it itself. */
  clockAnchors: readonly ClockAnchor[]
  /** Whether two portrait photos may stand side by side when the photo rect is landscape. */
  pairsPortraits: boolean
  /** cover: crop to fill photoRect; contain: show the whole photo inside it. */
  photoFit: 'cover' | 'contain'
  /** Where the photo goes on the canvas; null for no photo. Crops are chosen for this aspect. */
  photoRect(size: PixelSize, options: ThemeOptions): Rect | null
  /**
   * How far the subject may rise above the photo rect, as shares of the room above it. Null, or
   * absent, when it stays inside.
   */
  popOut?(options: ThemeOptions): { min: number; max: number } | null
  /** Opaque bottom layer: photo plus any frame, bars, or panels. */
  background(p: ThemeProps): ThemeNode
  /** Text the subject may cover (clock, masthead). Transparent elsewhere. */
  behind(p: ThemeProps): ThemeNode
  /**
   * Where the glass clock goes; the pipeline draws it between `behind` and the subject. Null, or
   * absent, when the clock is not glass; `behind` then draws it.
   */
  glassClock?(p: ThemeProps): GlassClock | null
  /** Where the bubble clock goes, for the theme that has one; drawn at the same depth as the glass clock. */
  bubbleClock?(p: ThemeProps): BubbleClock | null
  /** Where the weather symbol goes; null, or absent, when the weather is only text or not shown. */
  weatherIcon?(p: ThemeProps): WeatherIcon | null
  /** Text always above the subject (date, info). Transparent elsewhere. */
  front(p: ThemeProps): ThemeNode
  /**
   * Where a notification goes, over everything else; the pipeline draws it. Absent when the theme
   * draws notifications of its own in `front`.
   */
  notification?(p: ThemeProps): NotificationPlace
}
