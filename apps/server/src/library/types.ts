import type { ImmichClient } from '@cookieframe/immich'

/** Immich DTOs as the adapter returns them; the server never imports @immich/sdk directly. */
export type Asset = Awaited<ReturnType<ImmichClient['getAsset']>>
export type Face = Awaited<ReturnType<ImmichClient['getFaces']>>[number]
export type Album = Awaited<ReturnType<ImmichClient['listAlbums']>>[number]
export type Memory = Awaited<ReturnType<ImmichClient['getMemories']>>[number]

export const isVideo = (a: Asset): boolean => String(a.type).toUpperCase() === 'VIDEO'
export const isImage = (a: Asset): boolean => String(a.type).toUpperCase() === 'IMAGE'
