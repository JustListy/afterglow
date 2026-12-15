import { z } from 'zod'
import { catalogSchema, type MusicChoice } from '../types/music'
import { themeNames } from '../types/profile'
import { cloud, invoke } from './cloud'

export const momentId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const momentSchema = z.object({
  id: z.string().uuid(),
  content: z.string(),
  visibility: z.enum(['public', 'private']),
  hasImage: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  owned: z.boolean(),
  track: catalogSchema.required({ id: true }),
  author: z.object({
    name: z.string(), handle: z.string(), hasAvatar: z.boolean(),
    theme: z.object({ name: z.enum(themeNames), accent: z.string().optional(), background: z.string().optional() }),
  }),
})
export type Moment = z.infer<typeof momentSchema>
export type MomentImages = { id: string; photo?: string; avatar?: string }
export type Visibility = Moment['visibility']
export const wallPageSize = 12

function getCloud() {
  if (!cloud) throw new Error('Облачное подключение пока не настроено.')
  return cloud
}

export async function loadWall(handle?: string, before?: Moment) {
  const { data, error } = await getCloud().rpc('afterglow_wall', {
    profile_handle: handle ?? null, before_time: before?.createdAt ?? null, before_id: before?.id ?? null,
  })
  if (error) throw new Error('Стену не удалось загрузить.')
  return z.array(momentSchema).parse(data)
}

export async function loadMoment(id: string) {
  if (!momentId.test(id)) return
  const { data, error } = await getCloud().rpc('afterglow_moment', { post_id: id })
  if (error) throw new Error('Момент не удалось загрузить.')
  return data ? momentSchema.parse(data) : undefined
}

export async function momentImages(ids: string[]) {
  if (!ids.length) return []
  const result = await invoke<{ images: MomentImages[] }>('post-media', { action: 'sign', ids })
  return result?.images ?? []
}

export function canPublish(content: string, hasPhoto: boolean, music?: MusicChoice) {
  return Boolean(music && (content.trim() || hasPhoto) && Array.from(content.trim()).length <= 2000)
}

export async function saveMoment(input: {
  id: string; content: string; visibility: Visibility; music: MusicChoice; image?: Blob | null; previous?: Moment
}) {
  const { id, content, visibility, music, image, previous } = input
  let raw = ''
  if (image) {
    const bytes = new Uint8Array(await image.arrayBuffer())
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      raw += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
    }
  }
  await invoke('post-media', {
    action: previous ? 'update' : 'create', id, content, visibility, trackId: music.catalog?.id, manual: music.manual,
    photo: image ? 'replace' : image === undefined && previous?.hasImage ? 'keep' : 'none',
    image: image ? btoa(raw) : undefined, expectedAt: previous?.updatedAt,
  })
}

export async function removeMoment(moment: Moment) {
  await invoke('post-media', { action: 'delete', id: moment.id, expectedAt: moment.updatedAt })
}

export function momentLink(id: string) {
  const url = new URL(window.location.href)
  url.search = ''
  url.hash = `/post/${id}`
  return url.href
}
