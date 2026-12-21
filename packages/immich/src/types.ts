/**
 * Contract between the server and the Immich adapter. The server never imports @immich/sdk directly.
 * DTOs are passed through to ImmichFrame-compatible endpoints, so they keep Immich's field names,
 * with v4 `null`s normalised the way v3 shaped them (see SPEC §4.2).
 */
import type { AssetResponseDto, PersonResponseDto, AlbumResponseDto, TagResponseDto, MemoryResponseDto, AssetFaceResponseDto } from '@immich/sdk'

export interface ImmichAccount {
  url: string
  apiKey: string
}

export interface ServerVersion {
  major: number
  minor: number
  patch: number
}

/** SPEC §4.1 */
export type VersionSupport =
  | { kind: 'supported'; generation: 'v4' }
  | { kind: 'supported'; generation: 'v3' }
  | { kind: 'unverified'; generation: 'v4' }
  | { kind: 'rejected'; reason: string }

export type Permission =
  | 'asset.read'
  | 'asset.statistics'
  | 'asset.view'
  | 'asset.download'
  | 'memory.read'
  | 'face.read'
  | 'album.read'
  | 'person.read'
  | 'tag.read'

export interface PermissionReport {
  version: ServerVersion
  support: VersionSupport
  missing: Permission[]
}

/** Filters accepted by random/statistics search; mirrors ImmichFrame's General/Account options. */
export interface AssetQuery {
  albumIds?: string[]
  personIds?: string[]
  tagIds?: string[]
  isFavorite?: boolean
  withArchived?: boolean
  includeVideos?: boolean
  takenAfter?: Date
  takenBefore?: Date
  rating?: number
}

export type SourceSize = 'preview' | 'fullsize'

export interface Fetched {
  bytes: Uint8Array
  contentType: string
}

export interface ImmichClient {
  readonly account: ImmichAccount
  version(): Promise<ServerVersion>
  checkPermissions(): Promise<PermissionReport>

  searchRandom(query: AssetQuery, size: number): Promise<AssetResponseDto[]>
  countAssets(query: AssetQuery): Promise<number>
  /** Helper for receipt filtering (smart search). v3 pages with `page`, v4 with `cursor`. */
  searchSmart(text: string, limit: number): Promise<AssetResponseDto[]>

  getAsset(id: string): Promise<AssetResponseDto>
  getAssetOcr(id: string): Promise<{ text: string; box: [number, number, number, number] }[]>
  getFaces(assetId: string): Promise<AssetFaceResponseDto[]>
  getMemories(forDate: Date): Promise<MemoryResponseDto[]>
  listAlbums(): Promise<AlbumResponseDto[]>
  /** Albums containing the asset (GET /albums?assetId=, v3.3+ and v4). */
  albumsForAsset(assetId: string): Promise<AlbumResponseDto[]>
  /**
   * Ids of every asset in the album, archived ones included. Album detail carries no assets in v3.3+
   * or v4, so this pages /search/metadata by cursor and keeps only `id`.
   */
  albumAssetIds(albumId: string): Promise<Set<string>>
  listPeople(): Promise<PersonResponseDto[]>
  listTags(): Promise<TagResponseDto[]>
  personThumbnail(personId: string): Promise<Fetched>

  /** SPEC §4.4: preview with edited=true, fullsize rules, same-host redirects only, Content-Type sniffing. */
  fetchSource(asset: AssetResponseDto, size: SourceSize): Promise<Fetched>
  thumbnail(id: string, size: 'thumbnail' | 'preview'): Promise<Fetched>
  /** Streams video playback, forwarding a Range header; used by legacy /api/Asset/{id}/Asset. */
  videoPlayback(id: string, range: string | null): Promise<Response>
}
