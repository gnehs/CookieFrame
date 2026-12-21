import { z } from 'zod'

export const NotifyRequest = z.object({
  title: z.string().min(1).max(40),
  message: z.string().max(120).optional(),
  icon: z.string().max(40).optional(),
  imageUrl: z.string().url().optional(),
  durationSec: z.number().min(5).max(600).default(30),
  priority: z.enum(['normal', 'high']).default('normal'),
  tag: z.string().max(64).optional(),
  devices: z.array(z.string()).default([]),
})
export type NotifyRequest = z.infer<typeof NotifyRequest>

export interface ActiveNotification extends Omit<NotifyRequest, 'durationSec' | 'imageUrl'> {
  id: string
  expiresAt: number
  /** Already fetched from a whitelisted host; never a URL at render time. */
  image: Uint8Array | null
}
