import { describe, expect, test } from 'bun:test'
import { OCCLUSION } from '@cookieframe/render/constants'
import { baseRequest, FIXED_NOW, loadPhoto, type FixtureName } from '../../test-fixtures/fixtures'
import { computeLayout, inspectFrame } from './index'

const MINUTES = 1440
const SIZE = { width: 640, height: 360 }
/** Below this share of occluded minutes the depth effect is effectively off for the fixture. */
const MIN_OCCLUDED_SHARE = 0.5

const fixtures: { name: FixtureName; theme: 'lockscreen' | 'cover' }[] = [
  { name: 'person-landscape', theme: 'lockscreen' },
  { name: 'bright-landscape', theme: 'lockscreen' },
  { name: 'person-landscape', theme: 'cover' },
]

describe('§15 clock readability over all 1,440 minutes', () => {
  for (const f of fixtures) {
    test(
      `${f.theme} on ${f.name}`,
      async () => {
        const req = baseRequest(f.theme, SIZE)
        req.photo = await loadPhoto(f.name)
        req.layout = await computeLayout({ ...req, photo: req.photo })
        const midnight = new Date(FIXED_NOW)
        midnight.setUTCHours(-8, 0, 0, 0)
        let occluded = 0
        const reasons = new Map<string, number>()
        for (let m = 0; m < MINUTES; m++) {
          const r = await inspectFrame({ ...req, now: new Date(midnight.getTime() + m * 60_000) })
          if (r.occluded) {
            occluded++
            const s = r.occlusionStats!
            expect(s.overall).toBeLessThanOrEqual(OCCLUSION.overallMax)
            expect(s.worstGlyph).toBeLessThanOrEqual(OCCLUSION.perGlyphMax)
            expect(s.worstTopHalf).toBeLessThanOrEqual(OCCLUSION.glyphTopHalfMax)
            expect(s.semi).toBeLessThanOrEqual(OCCLUSION.semiTransparentMax)
          } else {
            expect(r.occlusionRejectReason).toBeTruthy()
            reasons.set(r.occlusionRejectReason!, (reasons.get(r.occlusionRejectReason!) ?? 0) + 1)
          }
        }
        if (req.layout.occlusionAllowed) expect(occluded / MINUTES).toBeGreaterThanOrEqual(MIN_OCCLUDED_SHARE)
        console.log(`${f.theme}/${f.name}: occluded ${occluded}/${MINUTES}`, Object.fromEntries(reasons))
      },
      120_000,
    )
  }
})
