import type { ThemeId } from '@cookieframe/shared'
import { agenda } from './themes/agenda'
import { bubble } from './themes/bubble'
import { cinema } from './themes/cinema'
import { classic } from './themes/classic'
import { cover } from './themes/cover'
import { gallery } from './themes/gallery'
import { lockscreen } from './themes/lockscreen'
import { night } from './themes/night'
import type { Theme } from './types'

export type { BubbleClock, Emphasis, GlassClock, Rect, RgbaImage, Theme, ThemeNode, ThemeProps, WeatherIcon, WeatherKind } from './types'
export { approvalScreen } from './approval'
export { identifyOverlay } from './identify'
export { infoLines, infoOverlay } from './info'
export { weatherKind } from './common'
export { clockText, formatDate, zonedParts } from './format'

export const themes: Record<ThemeId, Theme> = { classic, lockscreen, cover, gallery, agenda, cinema, bubble, night }
