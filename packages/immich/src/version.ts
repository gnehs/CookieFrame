import type { ServerVersion, VersionSupport } from './types'

export function classifyVersion(v: ServerVersion): VersionSupport {
  if (v.major >= 5) return { kind: 'unverified', generation: 'v4' }
  if (v.major === 4) return { kind: 'supported', generation: 'v4' }
  if (v.major === 3 && v.minor >= 3) return { kind: 'supported', generation: 'v3' }
  return {
    kind: 'rejected',
    reason: `Immich ${v.major}.${v.minor}.${v.patch} 版本過舊，請升級至 3.3.0 以上（建議 4.x）`,
  }
}

/** Smart search paging and null handling follow this, not the raw version. */
export function generationOf(support: VersionSupport): 'v3' | 'v4' {
  return support.kind === 'rejected' ? 'v3' : support.generation
}
