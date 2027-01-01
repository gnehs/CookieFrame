/** A calendar day, whatever the zone it was read in. */
export interface Day {
  year: number
  month: number
  day: number
}

const STEMS = '甲乙丙丁戊己庚辛壬癸'
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥'
const ZODIAC = '鼠牛虎兔龍蛇馬羊猴雞狗豬'
const DIGITS = ['十', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
const MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二']
/** Every 15° of the sun's longitude, from the March equinox. */
const TERMS = ['春分', '清明', '穀雨', '立夏', '小滿', '芒種', '夏至', '小暑', '大暑', '立秋', '處暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒', '立春', '雨水', '驚蟄']

const SOLAR_FESTIVALS: Record<string, string> = {
  '1-1': '元旦',
  '2-14': '情人節',
  '2-28': '和平紀念日',
  '4-4': '兒童節',
  '5-1': '勞動節',
  '8-8': '父親節',
  '9-28': '教師節',
  '10-10': '國慶日',
  '10-31': '萬聖節',
  '12-25': '聖誕節',
}
const LUNAR_FESTIVALS: Record<string, string> = {
  '1-1': '春節',
  '1-15': '元宵節',
  '5-5': '端午節',
  '7-7': '七夕',
  '7-15': '中元節',
  '8-15': '中秋節',
  '9-9': '重陽節',
}

const HOUR = 3_600_000
/** Midnight in UTC+8, the zone the lunar calendar and the solar terms are reckoned in. */
const midnight = (d: Day) => Date.UTC(d.year, d.month - 1, d.day) - 8 * HOUR

const chinese = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric' })

function lunarNumbers(at: number) {
  const parts = Object.fromEntries(chinese.formatToParts(at).map((p) => [p.type as string, p.value]))
  // A leap month is written like "6bis".
  return { year: Number(parts.relatedYear), month: Number.parseInt(parts.month!, 10), leap: /\D/.test(parts.month!), day: Number(parts.day) }
}

export interface LunarDay {
  /** 丙午 */
  year: string
  /** 馬 */
  zodiac: string
  /** 十一月, 閏六月 */
  month: string
  /** 初八, 十四, 廿五, 三十 */
  day: string
}

export function lunarDay(d: Day): LunarDay {
  const n = lunarNumbers(midnight(d) + 12 * HOUR)
  const cycle = (((n.year - 4) % 60) + 60) % 60
  const tens = n.day <= 10 ? '初' : n.day < 20 ? '十' : n.day === 20 ? '二' : n.day < 30 ? '廿' : '三'
  return {
    year: STEMS[cycle % 10]! + BRANCHES[cycle % 12]!,
    zodiac: ZODIAC[cycle % 12]!,
    month: `${n.leap ? '閏' : ''}${MONTHS[n.month - 1]}月`,
    day: tens + DIGITS[n.day % 10],
  }
}

/** The sun's apparent longitude in degrees, good to about 0.01° (Meeus, Astronomical Algorithms, ch. 25). */
function sunLongitude(at: number): number {
  const rad = Math.PI / 180
  const t = (at / 86_400_000 + 2_440_587.5 - 2_451_545) / 36_525
  const mean = 280.46646 + 36_000.76983 * t + 0.0003032 * t * t
  const m = (357.52911 + 35_999.05029 * t) * rad
  const centre = (1.914602 - 0.004817 * t) * Math.sin(m) + 0.019993 * Math.sin(2 * m) + 0.000289 * Math.sin(3 * m)
  const seen = mean + centre - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * rad)
  return ((seen % 360) + 360) % 360
}

/** The solar term that begins on this day, or the next one and how many days away it is. */
export function solarTerm(d: Day): { name: string; inDays: number } {
  const start = midnight(d)
  const sector = (day: number) => Math.floor(sunLongitude(start + day * 24 * HOUR) / 15)
  const now = sector(0)
  let inDays = 0
  while (sector(inDays + 1) === now) inDays++
  return { name: TERMS[(now + 1) % 24]!, inDays }
}

export function festival(d: Day): string | null {
  const at = midnight(d) + 12 * HOUR
  const lunar = lunarNumbers(at)
  const tomorrow = lunarNumbers(at + 24 * HOUR)
  if (tomorrow.month === 1 && tomorrow.day === 1) return '除夕'
  const byMoon = lunar.leap ? undefined : LUNAR_FESTIVALS[`${lunar.month}-${lunar.day}`]
  if (byMoon) return byMoon
  const secondSunday = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay() === 0 && d.day > 7 && d.day <= 14
  if (d.month === 5 && secondSunday) return '母親節'
  return SOLAR_FESTIVALS[`${d.month}-${d.day}`] ?? null
}

const SYNODIC_MONTH = 29.530588853 * 24 * HOUR
/** A new moon: 2000-01-06 18:14 UTC. */
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14)

/** How far the moon is through its month: 0 new, 0.25 first quarter, 0.5 full. Good to about half a day. */
export function moonPhase(at: Date): number {
  const months = (at.getTime() - NEW_MOON) / SYNODIC_MONTH
  return months - Math.floor(months)
}

/** The solar term this day falls in: the one that begins on it, or the last one that did. */
export function currentTerm(d: Day): string {
  const next = solarTerm(d)
  return next.inDays === 0 ? next.name : TERMS[(TERMS.indexOf(next.name) + 23) % 24]!
}

const QUARTERS = ['', '一刻', '二刻', '三刻']

/**
 * The hour as the twelve double-hours count it: 子 runs from 23:00 to 01:00, each double-hour has a
 * first half (初) and a second (正), and each half four quarters. 09:41 is 巳初二刻; 12:00 is 午正.
 */
export function doubleHour(hour: number, minute: number): string {
  return BRANCHES[Math.floor(((hour + 1) % 24) / 2)]! + (hour % 2 === 1 ? '初' : '正') + QUARTERS[Math.floor(minute / 15)]!
}
