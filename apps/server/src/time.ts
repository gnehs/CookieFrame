interface Parts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

export function zonedParts(d: Date, timeZone: string): Parts {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    formatters.set(timeZone, f)
  }
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, Number(x.value)]))
  return { year: p.year!, month: p.month!, day: p.day!, hour: p.hour!, minute: p.minute!, second: p.second! }
}

/** Offset of `timeZone` from UTC at `d`, in minutes. */
export function offsetMinutes(d: Date, timeZone: string): number {
  const p = zonedParts(d, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000)
}

/** A C# local DateTime as System.Text.Json writes it: 2026-12-21T10:00:00+08:00 */
export function toLocalIsoWithOffset(d: Date, timeZone: string): string {
  const p = zonedParts(d, timeZone)
  const off = offsetMinutes(d, timeZone)
  const pad = (n: number) => String(n).padStart(2, '0')
  const sign = off < 0 ? '-' : '+'
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
}

/** [local midnight, next local midnight) around `d`. */
export function dayRange(d: Date, timeZone: string): { start: Date; end: Date } {
  const p = zonedParts(d, timeZone)
  const guess = Date.UTC(p.year, p.month - 1, p.day)
  const start = new Date(guess - offsetMinutes(new Date(guess), timeZone) * 60_000)
  const next = Date.UTC(p.year, p.month - 1, p.day + 1)
  const end = new Date(next - offsetMinutes(new Date(next), timeZone) * 60_000)
  return { start, end }
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h! * 60 + m!
}

/** Whether `d` falls in the night window [start, end), which may wrap past midnight. */
export function isNight(d: Date, start: string, end: string, timeZone: string): boolean {
  const p = zonedParts(d, timeZone)
  const now = p.hour * 60 + p.minute
  const s = minutesOf(start)
  const e = minutesOf(end)
  if (s === e) return false
  return s < e ? now >= s && now < e : now >= s || now < e
}

/** Next whole minute strictly after `ms`. */
export function nextMinute(ms: number): number {
  return (Math.floor(ms / 60_000) + 1) * 60_000
}

const CS_TOKEN = /('[^']*'|"[^"]*"|\\.|d{1,4}|M{1,4}|y{1,5}|H{1,2}|h{1,2}|m{1,2}|s{1,2}|t{1,2}|f{1,7}|.)/g

/** Subset of .NET custom date format strings, enough for PhotoDateFormat (e.g. MM/dd/yyyy). */
export function formatCsDate(d: Date, format: string, language: string, timeZone: string): string {
  const p = zonedParts(d, timeZone)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  const locale = (() => {
    try {
      return new Intl.Locale(language).toString()
    } catch {
      return 'en'
    }
  })()
  const name = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone, ...opts }).format(d)
  return format.replace(CS_TOKEN, (t) => {
    switch (t) {
      case 'd': return String(p.day)
      case 'dd': return pad(p.day)
      case 'ddd': return name({ weekday: 'short' })
      case 'dddd': return name({ weekday: 'long' })
      case 'M': return String(p.month)
      case 'MM': return pad(p.month)
      case 'MMM': return name({ month: 'short' })
      case 'MMMM': return name({ month: 'long' })
      case 'y': return String(p.year % 100)
      case 'yy': return pad(p.year % 100)
      case 'yyy': case 'yyyy': case 'yyyyy': return pad(p.year, t.length)
      case 'H': return String(p.hour)
      case 'HH': return pad(p.hour)
      case 'h': return String(p.hour % 12 || 12)
      case 'hh': return pad(p.hour % 12 || 12)
      case 'm': return String(p.minute)
      case 'mm': return pad(p.minute)
      case 's': return String(p.second)
      case 'ss': return pad(p.second)
      case 't': return p.hour < 12 ? 'A' : 'P'
      case 'tt': return p.hour < 12 ? 'AM' : 'PM'
    }
    if (/^f+$/.test(t)) return '0'.repeat(t.length)
    if (t.startsWith("'") || t.startsWith('"')) return t.slice(1, -1)
    if (t.startsWith('\\')) return t.slice(1)
    return t
  })
}
