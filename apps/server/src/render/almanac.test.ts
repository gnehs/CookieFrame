import { describe, expect, test } from 'bun:test'
import { festival, lunarDay, solarTerm, type Day } from '@cookieframe/themes'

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
