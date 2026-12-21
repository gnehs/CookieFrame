import { join } from 'node:path'
import {
  PanelCalibration,
  ThemeOptions,
  type PreparedPhoto,
  type RenderRequest,
  type ThemeId,
} from '@cookieframe/shared'

const DIR = import.meta.dir

export type FixtureName = 'person-landscape' | 'person-portrait' | 'scenery-portrait' | 'bright-landscape'

const CAPTIONS: Record<FixtureName, { city: string; country: string; description: string; takenAt: string }> = {
  'person-landscape': { city: '花蓮縣', country: '台灣', description: '傍晚的縱谷，風很大', takenAt: '2023-05-04T17:42:00+08:00' },
  'person-portrait': { city: '台北市', country: '台灣', description: '', takenAt: '2024-11-02T15:10:00+08:00' },
  'scenery-portrait': { city: '', country: '日本', description: '', takenAt: '2022-08-15T18:30:00+09:00' },
  'bright-landscape': { city: '合歡山', country: '台灣', description: '第一場雪', takenAt: '2021-01-09T09:00:00+08:00' },
}

export async function loadPhoto(name: FixtureName, opts: { matte?: boolean; personName?: string } = {}): Promise<PreparedPhoto> {
  const source = new Uint8Array(await Bun.file(join(DIR, `${name}.jpg`)).arrayBuffer())
  const metaFile = Bun.file(join(DIR, `${name}.json`))
  const info = (await metaFile.exists())
    ? ((await metaFile.json()) as { width: number; height: number; face: { x: number; y: number; w: number; h: number } })
    : null
  const matteFile = Bun.file(join(DIR, `${name}.matte.png`))
  const matte = opts.matte !== false && (await matteFile.exists()) ? new Uint8Array(await matteFile.arrayBuffer()) : null
  const c = CAPTIONS[name]
  const size = info ?? (name === 'scenery-portrait' ? { width: 1600, height: 2400 } : { width: 3000, height: 2000 })
  return {
    meta: {
      assetId: name,
      width: size.width,
      height: size.height,
      takenAt: new Date(c.takenAt),
      city: c.city,
      country: c.country,
      description: c.description,
      exif: { camera: 'FUJIFILM X-T5', lens: 'XF23mmF1.4 R LM WR', fNumber: 1.4, exposureTime: '1/250', iso: 160, focalLength: 23 },
      faces: info ? [{ box: info.face, personName: opts.personName ?? '小餅' }] : [],
    },
    source,
    matte,
  }
}

/** 2026-12-21 (Mon) 09:41 Asia/Taipei. */
export const FIXED_NOW = new Date('2026-12-21T01:41:00Z')

export function baseRequest(theme: ThemeId, size: { width: number; height: number }): RenderRequest {
  return {
    size,
    rotation: 0,
    theme,
    options: ThemeOptions.parse({}),
    calibration: PanelCalibration.parse({}),
    now: FIXED_NOW,
    timeZone: 'Asia/Taipei',
    photo: null,
    pairedPhoto: null,
    layout: null,
    weather: { location: '花蓮', temperature: 22.4, unit: '°C', description: '多雲', icon: '03d' },
    events: [
      { title: '牙醫回診', start: new Date('2026-12-21T02:30:00Z'), end: new Date('2026-12-21T03:30:00Z'), allDay: false },
      {
        title: '和設計團隊討論年終展覽的佈置方案與預算分配，順便確認場地租借時間',
        start: new Date('2026-12-21T06:00:00Z'),
        end: new Date('2026-12-21T07:30:00Z'),
        allDay: false,
      },
      { title: '冬至：記得買湯圓', start: new Date('2026-12-20T16:00:00Z'), end: new Date('2026-12-21T16:00:00Z'), allDay: true },
    ],
    notification: null,
    identify: null,
  }
}
