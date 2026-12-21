const WEEKDAY_LONG = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const WEEKDAY_SHORT = ['週日', '週一', '週二', '週三', '週四', '週五', '週六']

export interface ZonedParts {
  year: number
  month: number
  day: number
  weekday: number
  hour: number
  minute: number
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>()

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  let fmt = partsFormatters.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
    })
    partsFormatters.set(timeZone, fmt)
  }
  const out: Record<string, string> = {}
  for (const p of fmt.formatToParts(date)) out[p.type] = p.value
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(out.weekday ?? '')
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    weekday,
    hour: Number(out.hour),
    minute: Number(out.minute),
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * date-fns style subset: yyyy, M, MM, d, dd, EEEE (星期日), EEE (週日), H, HH, h, hh, mm, a (上午/下午),
 * and 'quoted literals'.
 */
export function formatDate(date: Date, timeZone: string, pattern: string): string {
  const p = zonedParts(date, timeZone)
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12
  return pattern.replace(/yyyy|MM|M|dd|d|EEEE|EEE|HH|H|hh|h|mm|a|'[^']*'/g, (tok) => {
    switch (tok) {
      case 'yyyy': return String(p.year)
      case 'MM': return pad(p.month)
      case 'M': return String(p.month)
      case 'dd': return pad(p.day)
      case 'd': return String(p.day)
      case 'EEEE': return WEEKDAY_LONG[p.weekday] ?? ''
      case 'EEE': return WEEKDAY_SHORT[p.weekday] ?? ''
      case 'HH': return pad(p.hour)
      case 'H': return String(p.hour)
      case 'hh': return pad(h12)
      case 'h': return String(h12)
      case 'mm': return pad(p.minute)
      case 'a': return p.hour < 12 ? '上午' : '下午'
      default: return tok.slice(1, -1)
    }
  })
}

export interface ClockText {
  time: string
  /** 上午 / 下午 in 12-hour mode, otherwise null. */
  period: string | null
}

export function clockText(date: Date, timeZone: string, hour12: boolean): ClockText {
  const p = zonedParts(date, timeZone)
  if (!hour12) return { time: `${pad(p.hour)}:${pad(p.minute)}`, period: null }
  const h = p.hour % 12 === 0 ? 12 : p.hour % 12
  return { time: `${h}:${pad(p.minute)}`, period: p.hour < 12 ? '上午' : '下午' }
}

export function formatEventTime(start: Date, end: Date, allDay: boolean, timeZone: string): string {
  if (allDay) return '整天'
  return `${formatDate(start, timeZone, 'HH:mm')}–${formatDate(end, timeZone, 'HH:mm')}`
}

/** "台北・2023年5月4日"; drops whichever half is missing. */
export function photoCaption(
  meta: { city: string; country: string; takenAt: Date | null } | null,
  timeZone: string,
): string {
  if (!meta) return ''
  const place = meta.city || meta.country
  const when = meta.takenAt ? formatDate(meta.takenAt, timeZone, "yyyy年M月d日") : ''
  return [place, when].filter(Boolean).join('・')
}
