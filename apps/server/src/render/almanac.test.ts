import { describe, expect, test } from 'bun:test'
import { currentTerm, doubleHour, festival, lunarDay, moonPhase, solarTerm, type Day } from '@cookieframe/themes'

const day = (s: string): Day => {
  const [year, month, d] = s.split('-').map(Number) as [number, number, number]
  return { year, month, day: d }
}

/** From the Hong Kong Observatory's conversion tables. */
describe('the page of the tear-off calendar', () => {
  test('lunar dates', () => {
    const at = (s: string) => Object.values(lunarDay(day(s))).join(' ')
    expect(at('2026-02-16')).toBe('乙巳 蛇 十二月 廿九')
    expect(at('2026-02-17')).toBe('丙午 馬 正月 初一')
    expect(at('2025-07-25')).toBe('乙巳 蛇 閏六月 初一')
    expect(at('2026-12-28')).toBe('丙午 馬 十一月 二十')
    expect(at('2033-12-22')).toBe('癸丑 牛 閏十一月 初一')
  })

  test('solar terms fall on their day', () => {
    const terms = { '2026-02-04': '立春', '2026-04-05': '清明', '2025-12-21': '冬至', '2026-12-22': '冬至', '2027-01-05': '小寒' }
    for (const [date, name] of Object.entries(terms)) expect(solarTerm(day(date))).toEqual({ name, inDays: 0 })
    expect(solarTerm(day('2026-12-21'))).toEqual({ name: '冬至', inDays: 1 })
    expect(solarTerm(day('2026-12-23'))).toEqual({ name: '小寒', inDays: 13 })
  })

  test('festivals by either calendar', () => {
    expect(['2026-02-16', '2026-02-17', '2026-06-19', '2026-09-25', '2026-05-10', '2026-10-10', '2026-12-21'].map((d) => festival(day(d)))).toEqual(['除夕', '春節', '端午節', '中秋節', '母親節', '國慶日', null])
    // The leap sixth month does not repeat the festivals of the year.
    expect(festival(day('2025-08-29'))).toBe('七夕')
  })
})

describe('the moon of the night theme', () => {
  /** Distance round the month, so that a day before new and a day after are as near. */
  const off = (at: string, phase: number) => Math.abs(((moonPhase(new Date(at)) - phase + 1.5) % 1) - 0.5)

  test('is new and full at the eclipses of 2024 and 2025', () => {
    expect(off('2024-04-08T18:21:00Z', 0)).toBeLessThan(0.03)
    expect(off('2025-09-07T18:09:00Z', 0.5)).toBeLessThan(0.03)
  })

  test('waxes towards the full moon of the thirteenth day', () => {
    const phase = moonPhase(new Date('2026-12-21T01:41:00Z'))
    expect(phase).toBeGreaterThan(0.35)
    expect(phase).toBeLessThan(0.5)
  })
})

describe('the almanac page of the seasons theme', () => {
  test('the term a day falls in', () => {
    expect(currentTerm(day('2026-12-21'))).toBe('大雪')
    expect(currentTerm(day('2026-12-22'))).toBe('冬至')
    expect(currentTerm(day('2027-01-04'))).toBe('冬至')
    expect(currentTerm(day('2026-03-19'))).toBe('驚蟄')
    expect(currentTerm(day('2026-03-20'))).toBe('春分')
  })

  test('double-hours, their halves and quarters', () => {
    expect(doubleHour(9, 41)).toBe('巳初二刻')
    expect(doubleHour(12, 0)).toBe('午正')
    expect(doubleHour(23, 59)).toBe('子初三刻')
    expect(doubleHour(0, 15)).toBe('子正一刻')
    expect(doubleHour(22, 14)).toBe('亥正')
  })
})
