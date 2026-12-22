/** Three box passes over one float plane; close enough to a Gaussian and independent of radius. */
export function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round(Math.sqrt(4 * sigma * sigma + 1) / 2 - 0.5))
  const span = 2 * r + 1
  let a = src
  let b = new Float32Array(src.length)
  const pass = (from: Float32Array, to: Float32Array, lines: number, len: number, line: number, step: number) => {
    for (let l = 0; l < lines; l++) {
      const o = l * line
      let sum = from[o]! * r
      for (let i = 0; i <= r; i++) sum += from[o + Math.min(i, len - 1) * step]!
      for (let i = 0; i < len; i++) {
        to[o + i * step] = sum / span
        sum += from[o + Math.min(i + r + 1, len - 1) * step]! - from[o + Math.max(i - r, 0) * step]!
      }
    }
  }
  for (let k = 0; k < 3; k++) {
    pass(a, b, h, w, w, 1)
    const out = k === 0 ? new Float32Array(src.length) : a
    pass(b, out, w, h, 1, w)
    a = out
  }
  return a
}
