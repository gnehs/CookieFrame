import ICAL from 'ical.js'
import type { CalendarEvent } from '@cookieframe/shared'
import { dayRange, toLocalIsoWithOffset } from '../time'

/** Swagger `IAppointment` (Appointment.cs; times as system-local DateTime, Duration as TimeSpan). */
export interface LegacyAppointment {
  startTime: string
  duration: string
  endTime: string
  summary: string | null
  description: string | null
  location: string | null
}

interface Occurrence {
  start: Date
  end: Date
  allDay: boolean
  summary: string
  description: string
  location: string
}

const CACHE_MS = 15 * 60_000
const MAX_ITERATIONS = 5_000

/** C# TimeSpan.ToString(): [-][d.]hh:mm:ss */
export function formatTimeSpan(ms: number): string {
  const sign = ms < 0 ? '-' : ''
  let s = Math.floor(Math.abs(ms) / 1000)
  const days = Math.floor(s / 86400)
  s -= days * 86400
  const p = (n: number) => String(n).padStart(2, '0')
  return `${sign}${days ? `${days}.` : ''}${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`
}

/** Occurrences of every VEVENT (recurrences expanded) overlapping [from, to). */
export function occurrencesBetween(ics: string, from: Date, to: Date): Occurrence[] {
  const root = new ICAL.Component(ICAL.parse(ics))
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz)
  const vevents = root.getAllSubcomponents('vevent')
  const exceptions = vevents.filter((v) => v.hasProperty('recurrence-id'))
  const out: Occurrence[] = []
  const push = (e: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    const s = start.toJSDate()
    const en = end.toJSDate()
    if (s < to && en > from) {
      out.push({ start: s, end: en, allDay: start.isDate, summary: e.summary ?? '', description: e.description ?? '', location: e.location ?? '' })
    }
  }
  for (const v of vevents) {
    if (v.hasProperty('recurrence-id')) continue
    const event = new ICAL.Event(v)
    for (const ex of exceptions) if (ex.getFirstPropertyValue('uid') === event.uid) event.relateException(ex)
    if (!event.isRecurring()) {
      push(event, event.startDate, event.endDate ?? event.startDate)
      continue
    }
    const it = event.iterator()
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const t = it.next()
      if (!t || t.toJSDate() >= to) break
      const d = event.getOccurrenceDetails(t)
      push(d.item, d.startDate, d.endDate)
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime())
}

/** iCal calendars from General.Webcalendars; today's appointments, cached 15 minutes. */
export class CalendarProvider {
  private cache: { key: string; value: Occurrence[]; expires: number } | null = null

  constructor(
    private readonly urls: () => string[],
    private readonly timeZone: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async today(): Promise<Occurrence[]> {
    const urls = this.urls()
    const { start, end } = dayRange(this.now(), this.timeZone)
    const key = `${urls.join('\n')}|${start.toISOString()}`
    if (this.cache && this.cache.key === key && this.cache.expires > Date.now()) return this.cache.value
    const all: Occurrence[] = []
    for (const raw of urls) {
      try {
        const url = new URL(raw.replace(/^webcal:\/\//i, 'https://'))
        const headers: Record<string, string> = {}
        if (url.username || url.password) {
          headers.authorization = `Basic ${btoa(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`)}`
          url.username = ''
          url.password = ''
        }
        const r = await this.fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000) })
        if (!r.ok) {
          console.error(`Failed to load calendar data from '${url.href}' (Status: ${r.status})`)
          continue
        }
        all.push(...occurrencesBetween(await r.text(), start, end))
      } catch (e) {
        console.error(`Calendar '${raw}' failed: ${(e as Error).message}`)
      }
    }
    this.cache = { key, value: all, expires: Date.now() + CACHE_MS }
    return all
  }

  async legacy(): Promise<LegacyAppointment[]> {
    return (await this.today()).map((o) => ({
      startTime: toLocalIsoWithOffset(o.start, this.timeZone),
      duration: formatTimeSpan(o.end.getTime() - o.start.getTime()),
      endTime: toLocalIsoWithOffset(o.end, this.timeZone),
      summary: o.summary,
      description: o.description,
      location: o.location,
    }))
  }

  async forRender(): Promise<CalendarEvent[]> {
    return (await this.today()).map((o) => ({ title: o.summary, start: o.start, end: o.end, allDay: o.allDay }))
  }
}
