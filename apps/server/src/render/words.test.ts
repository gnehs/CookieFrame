import { expect, test } from 'bun:test'
import { LETTERS, litCells } from '@cookieframe/themes'

const read = (hour: number, minute: number) => LETTERS.filter((_, i) => litCells(hour, minute).has(i)).join('')

test('the lit characters read as the time', () => {
  expect(read(9, 41)).toBe('現在是早上九點四十一分')
  expect(read(0, 0)).toBe('現在是凌晨十二點整')
  expect(read(12, 5)).toBe('現在是中午十二點零五分')
  expect(read(14, 10)).toBe('現在是下午兩點十分')
  expect(read(23, 20)).toBe('現在是晚上十一點二十分')
})

test('every minute of the day reads differently', () => {
  const said = new Set(Array.from({ length: 1440 }, (_, m) => read(Math.floor(m / 60), m % 60)))
  expect(said.size).toBe(1440)
  for (const s of said) expect(s).toMatch(/^現在是(凌晨|早上|中午|下午|晚上)([一兩三四五六七八九十]|十[一二])點(整|零[一二三四五六七八九]分|[二三四五]?十[一二三四五六七八九]?分)$/)
})
