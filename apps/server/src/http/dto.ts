/**
 * Projections onto ImmichFrame's swagger shapes (openApi/swagger.json at bb87a50). Only fields the
 * swagger lists are emitted: nullable ones always (null when absent), non-nullable optional ones only
 * when present. Enums use .NET's camelCase string converter ("IMAGE" → "image").
 */
import type { Album, Asset, Face } from '../library/types'

type Obj = Record<string, unknown>

function pick(src: Obj | null | undefined, nullable: string[], optional: string[] = [], required: string[] = []): Obj {
  const s = src ?? {}
  const out: Obj = {}
  for (const k of required) out[k] = s[k]
  for (const k of nullable) out[k] = s[k] ?? null
  for (const k of optional) if (s[k] !== undefined && s[k] !== null) out[k] = s[k]
  return out
}

const camelEnum = (v: unknown): unknown => {
  if (typeof v !== 'string') return v
  const parts = v.toLowerCase().split(/[-_ ]/)
  return parts[0] + parts.slice(1).map((p) => p[0]!.toUpperCase() + p.slice(1)).join('')
}

/** v3 duration "0:00:12.345000" → milliseconds; v4 already numeric. */
function durationMs(v: unknown): number | null {
  if (typeof v === 'number') return Math.round(v)
  if (typeof v !== 'string') return null
  const m = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(v)
  return m ? Math.round(((+m[1]! * 60 + +m[2]!) * 60 + +m[3]!) * 1000) : null
}

function user(u: Obj | undefined) {
  if (!u) return undefined
  return { ...pick(u, [], [], ['avatarColor', 'email', 'id', 'name', 'profileChangedAt', 'profileImagePath']), avatarColor: camelEnum(u.avatarColor) }
}

function peopleUser(u: Obj) {
  return { ...pick(u, [], [], ['avatarColor', 'email', 'id', 'name', 'profileChangedAt', 'profileImagePath', 'role']), avatarColor: camelEnum(u.avatarColor), role: camelEnum(u.role) }
}

export function personDto(p: Obj) {
  return {
    birthDate: p.birthDate ?? null,
    color: p.color ?? null,
    id: p.id,
    isFavorite: p.isFavorite ?? null,
    ...(p.isHidden !== undefined ? { isHidden: p.isHidden } : {}),
    name: p.name ?? '',
    otherPeople: ((p.otherPeople as Obj[] | undefined) ?? []).map((o) => ({ birthDate: o.birthDate ?? null, name: o.name ?? '', role: camelEnum(o.role), sharedById: o.sharedById })),
    sharedBy: ((p.sharedBy as Obj[] | undefined) ?? []).map(peopleUser),
    sharedWith: ((p.sharedWith as Obj[] | undefined) ?? []).map(peopleUser),
    thumbnailPath: p.thumbnailPath ?? '',
    updatedAt: p.updatedAt ?? null,
  }
}

function tagDto(t: Obj) {
  return { color: t.color ?? null, createdAt: t.createdAt, id: t.id, name: t.name, parentId: t.parentId ?? null, updatedAt: t.updatedAt, value: t.value }
}

const EXIF_FIELDS = [
  'city', 'country', 'dateTimeOriginal', 'description', 'exifImageHeight', 'exifImageWidth', 'exposureTime', 'fNumber', 'fileSizeInByte',
  'focalLength', 'iso', 'latitude', 'lensModel', 'longitude', 'make', 'model', 'modifyDate', 'orientation', 'projectionType', 'rating', 'state', 'timeZone',
]

export function assetDto(a: Asset, immichServerUrl: string | null) {
  const s = a as unknown as Obj
  const stack = s.stack as Obj | null | undefined
  const owner = user(s.owner as Obj | undefined)
  return {
    immichServerUrl,
    checksum: a.checksum,
    createdAt: a.createdAt,
    duplicateId: a.duplicateId ?? null,
    duration: durationMs(s.duration),
    ...(a.exifInfo ? { exifInfo: pick(a.exifInfo as Obj, EXIF_FIELDS) } : {}),
    fileCreatedAt: a.fileCreatedAt,
    fileModifiedAt: a.fileModifiedAt,
    ...(a.hasMetadata !== undefined ? { hasMetadata: a.hasMetadata } : {}),
    height: a.height ?? null,
    id: a.id,
    ...pick(s, [], ['isArchived', 'isEdited', 'isFavorite', 'isOffline', 'isTrashed']),
    libraryId: a.libraryId ?? null,
    livePhotoVideoId: a.livePhotoVideoId ?? null,
    localDateTime: a.localDateTime,
    originalFileName: a.originalFileName,
    originalMimeType: a.originalMimeType ?? null,
    originalPath: a.originalPath,
    ...(owner ? { owner } : {}),
    ownerId: a.ownerId,
    people: a.people ? a.people.map((p) => personDto(p as unknown as Obj)) : null,
    resized: (s.resized as boolean | undefined) ?? null,
    ...(stack ? { stack: { ...pick(stack, [], ['assetCount'], ['id', 'primaryAssetId']) } } : {}),
    tags: a.tags ? a.tags.map((t) => tagDto(t as unknown as Obj)) : null,
    thumbhash: a.thumbhash ?? null,
    type: camelEnum(a.type),
    updatedAt: a.updatedAt,
    visibility: camelEnum(a.visibility),
    width: a.width ?? null,
  }
}

export function faceDto(f: Face) {
  const s = f as unknown as Obj
  return {
    boundingBoxX1: f.boundingBoxX1,
    boundingBoxX2: f.boundingBoxX2,
    boundingBoxY1: f.boundingBoxY1,
    boundingBoxY2: f.boundingBoxY2,
    id: f.id,
    imageHeight: f.imageHeight,
    imageWidth: f.imageWidth,
    ...(f.person ? { person: personDto(f.person as unknown as Obj) } : {}),
    ...(s.sourceType ? { sourceType: camelEnum(s.sourceType) } : {}),
  }
}

export function albumDto(al: Album) {
  const s = al as unknown as Obj
  return {
    albumName: al.albumName,
    albumThumbnailAssetId: al.albumThumbnailAssetId ?? null,
    albumUsers: ((s.albumUsers as Obj[] | undefined) ?? []).map((u) => ({ role: camelEnum(u.role), user: user(u.user as Obj) })),
    ...(al.assetCount !== undefined ? { assetCount: al.assetCount } : {}),
    contributorCounts: (s.contributorCounts as Obj[] | undefined)?.map((c) => pick(c, [], ['assetCount'], ['userId'])) ?? null,
    createdAt: al.createdAt,
    description: al.description ?? '',
    endDate: al.endDate ?? null,
    ...(al.hasSharedLink !== undefined ? { hasSharedLink: al.hasSharedLink } : {}),
    id: al.id,
    ...(al.isActivityEnabled !== undefined ? { isActivityEnabled: al.isActivityEnabled } : {}),
    lastModifiedAssetTimestamp: al.lastModifiedAssetTimestamp ?? null,
    ...(al.order ? { order: camelEnum(al.order) } : {}),
    ...(al.shared !== undefined ? { shared: al.shared } : {}),
    startDate: al.startDate ?? null,
    updatedAt: al.updatedAt,
  }
}

/** ClientSettingsDto field order. */
export const CLIENT_SETTINGS_FIELDS = [
  'Interval', 'TransitionDuration', 'DownloadImages', 'RenewImagesDuration', 'ShowClock', 'ClockFormat', 'ClockDateFormat', 'ShowPhotoDate',
  'ShowProgressBar', 'PhotoDateFormat', 'ShowImageDesc', 'ShowPeopleDesc', 'ShowTagsDesc', 'ShowAlbumName', 'ShowImageLocation',
  'ImageLocationFormat', 'PrimaryColor', 'SecondaryColor', 'Style', 'BaseFontSize', 'ShowWeatherDescription', 'WeatherIconUrl', 'ImageZoom',
  'ImagePan', 'ImageFill', 'PlayAudio', 'Layout', 'Language',
] as const

export function problem(status: number, detail: string) {
  const titles: Record<number, string> = { 400: 'Bad Request', 404: 'Not Found', 409: 'Conflict', 416: 'Range Not Satisfiable' }
  return { type: `https://tools.ietf.org/html/rfc9110#section-15.5.${status - 399}`, title: titles[status] ?? 'Error', status, detail }
}
