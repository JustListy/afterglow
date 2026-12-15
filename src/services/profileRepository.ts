import { z } from 'zod'
import { demoProfile } from '../features/profile/defaults'
import { isHex } from '../themes/themes'
import { moodOptions, musicKinds, themeNames, type Profile } from '../types/profile'
import { catalogSchema } from '../types/music'
import { httpsUrl, limits, validHandleFormat } from '../utils/validation'

const id = z.string().min(1).max(100)
const url = z.string().transform((value, context) => {
  const normalized = httpsUrl(value)
  if (normalized) return normalized
  context.addIssue({ code: 'custom', message: 'Укажите корректную HTTPS-ссылку' })
  return z.NEVER
})

const musicSchema = z.object({
  id, kind: z.enum(musicKinds), title: z.string().min(1).max(limits.title),
  artist: z.string().max(limits.artist).optional(), url: url.optional(), imageId: id.optional(), catalog: catalogSchema.optional(),
})
const socialSchema = z.object({ id, label: z.string().min(1).max(limits.label), url })
const profileShape = {
  name: z.string().trim().min(1).max(limits.name),
  handle: z.string().refine(validHandleFormat),
  bio: z.string().max(limits.bio),
  mood: z.enum(moodOptions),
  theme: z.object({ name: z.enum(themeNames), accent: z.string().refine(isHex).optional(), background: z.string().refine(isHex).optional() }),
  visibility: z.object({ track: z.boolean(), album: z.boolean(), artist: z.boolean() }),
  trackOfDay: id.optional(),
}
const normalizeProfile = (profile: Profile): Profile => ({
  ...profile,
  trackOfDay: profile.music.some((item) => item.id === profile.trackOfDay && item.kind === 'track')
    ? profile.trackOfDay : undefined,
})

export const profileSchema = z.object({
  ...profileShape,
  avatarId: id.optional(), coverId: id.optional(), backgroundId: id.optional(),
  socials: z.array(socialSchema).max(limits.socials),
  music: z.array(musicSchema).max(limits.music),
}).transform(normalizeProfile)

export const publicProfileSchema = z.object({
  ...profileShape,
  socials: z.array(socialSchema).max(limits.socials),
  music: z.array(musicSchema.omit({ imageId: true })).max(limits.music),
}).transform(normalizeProfile)

const storedProfile = z.object({ version: z.literal(1), profile: profileSchema })
export const storageKey = 'afterglow.profile'
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>
export interface ProfileRepository {
  load(): { profile: Profile; warning?: string }
  save(profile: Profile): Profile
}

export function createLocalRepository(storage: () => StoragePort): ProfileRepository {
  return {
    load() {
      try {
        const raw = storage().getItem(storageKey)
        return { profile: raw === null ? demoProfile() : storedProfile.parse(JSON.parse(raw)).profile }
      } catch {
        return { profile: demoProfile(), warning: 'Локальный профиль недоступен. Показан демонстрационный профиль. Сохранение заменит предыдущую запись, если хранилище доступно.' }
      }
    },
    save(profile) {
      const checked = profileSchema.parse(profile)
      try {
        storage().setItem(storageKey, JSON.stringify({ version: 1, profile: checked }))
      } catch (error) {
        const full = error instanceof DOMException && error.name === 'QuotaExceededError'
        throw new Error(full ? 'В хранилище браузера закончилось место.' : 'Браузер запретил доступ к локальному хранилищу.', { cause: error })
      }
      return checked
    },
  }
}

export const profileRepository = createLocalRepository(() => window.localStorage)
