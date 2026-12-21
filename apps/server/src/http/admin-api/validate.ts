import { validator } from 'hono/validator'
import type { z } from 'zod'

export function issues(e: z.ZodError): string {
  return e.issues.map((i) => `${i.path.join('.') || '(body)'}: ${i.message}`).join('; ')
}

/** Zod-backed Hono validator: 400 with a readable message, typed input for Hono RPC. */
export function zv<T extends z.ZodType, U extends 'json' | 'query'>(target: U, schema: T) {
  return validator(target, (value, c) => {
    const r = schema.safeParse(value)
    if (!r.success) return c.json({ error: issues(r.error) }, 400)
    return r.data as z.output<T>
  })
}

export const intParam = (raw: string | undefined, fallback: number, min: number, max: number): number => {
  const n = Number(raw)
  return Number.isFinite(n) && raw !== undefined && raw !== '' ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback
}

export const jpegResponse = (bytes: Uint8Array, headers: Record<string, string> = {}) =>
  new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', ...headers } })

export const imageResponse = (bytes: Uint8Array, contentType: string, cache = 'private, max-age=300') =>
  new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': contentType, 'cache-control': cache } })
