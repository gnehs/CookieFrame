import type { DeviceSettings, PixelSize, ThemeId, ThemeOptions } from './device'
import type { ActiveNotification } from './notify'

/** Normalised rectangle, all values in 0..1 of the full source photo. */
export interface NormRect {
  x: number
  y: number
  w: number
  h: number
}

export interface PhotoFace {
  box: NormRect
  personName: string
}

/** Camera settings for the info card; empty string / null when the file carries none. */
export interface PhotoExif {
  camera: string
  lens: string
  fNumber: number | null
  /** Immich's string form, e.g. "1/250". */
  exposureTime: string
  iso: number | null
  focalLength: number | null
}

export interface PhotoMeta {
  assetId: string
  /** Source pixel size of `source` buffer below. */
  width: number
  height: number
  takenAt: Date | null
  city: string
  country: string
  description: string
  faces: PhotoFace[]
  exif?: PhotoExif
}

/** A photo ready to render: decoded-able source plus optional matte of identical size. */
export interface PreparedPhoto {
  meta: PhotoMeta
  source: Uint8Array
  /** 8-bit grayscale PNG with the same pixel size as `source`; null when matting is unavailable. */
  matte: Uint8Array | null
}

export type ClockAnchor = 'top-center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/** Per photo × device × theme decision; cached in the `layouts` table. */
export interface Layout {
  /** Crop on the source photo, normalised. Null means "contain with blurred backdrop". */
  crop: NormRect | null
  /** Second portrait photo placed side-by-side (classic). */
  pairedAssetId: string | null
  clockAnchor: ClockAnchor
  /** Whether the subject may cover the clock at all for this layout. Re-checked each minute. */
  occlusionAllowed: boolean
  /** The crop leaves the head above the photo rect, where the cut-out is drawn. */
  popOut?: boolean
}

export interface WeatherInfo {
  location: string
  temperature: number
  unit: string
  description: string
  icon: string
}

export interface CalendarEvent {
  title: string
  start: Date
  end: Date
  allDay: boolean
}

export interface RenderRequest {
  size: PixelSize
  rotation: DeviceSettings['rotation']
  theme: ThemeId
  options: ThemeOptions
  calibration: DeviceSettings['calibration']
  now: Date
  /** IANA zone for clock/date text; the server uses process TZ. */
  timeZone: string
  photo: PreparedPhoto | null
  pairedPhoto: PreparedPhoto | null
  layout: Layout | null
  weather: WeatherInfo | null
  events: CalendarEvent[]
  notification: ActiveNotification | null
  /** Identify overlay: device name + 1px line test pattern. */
  identify: { name: string } | null
  /** Set until an admin approves the frame: it then shows only how to do that. */
  awaitingApproval?: { code: string; name: string } | null
  /** Draw the photo info card (date, place, camera) above everything but the identify overlay. */
  showInfo?: boolean
}

export interface RenderResult {
  jpeg: Uint8Array
  /** Layout that was actually used (computed when the request had none). */
  layout: Layout | null
  /** Why the clock is not occluded this minute, for the depth inspector. Null when occluded. */
  occlusionRejectReason: string | null
}
