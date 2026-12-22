import { composeFrame } from '@cookieframe/render'
import type { RenderRequest, RenderResult } from '@cookieframe/shared'
import { encodeJpeg } from './encode'

export { computeLayout, inspectFrame, type FrameInspection } from '@cookieframe/render'

/** One frame as the JPEG its panel shows. */
export async function renderFrame(req: RenderRequest): Promise<RenderResult> {
  const { image, layout, occlusionRejectReason } = await composeFrame(req)
  const jpeg = await encodeJpeg(image.data, image, {
    rotation: req.rotation,
    quality: req.calibration.jpegQuality,
    preserveDetail: req.calibration.dither !== 'off' || req.identify !== null,
  })
  return { jpeg, layout, occlusionRejectReason }
}
