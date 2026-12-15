import type { CatalogItem } from './music'

export const musicKinds = ['track', 'album', 'artist'] as const
export const moodOptions = ['Ночной вайб', 'Вдохновение', 'Спокойствие', 'Ностальгия', 'На подъёме'] as const
export const themeNames = ['Midnight', 'Void', 'Nostalgia', 'Phantom'] as const

export type Kind = typeof musicKinds[number]
export type Mood = typeof moodOptions[number]
export type ThemeName = typeof themeNames[number]
export type ThemeSettings = { name: ThemeName; accent?: string; background?: string }
export type BlockVisibility = Record<'track' | 'album' | 'artist', boolean>
export type SocialLink = { id: string; label: string; url: string }
export type MusicItem = { id: string; kind: Kind; title: string; artist?: string; url?: string; imageId?: string; catalog?: CatalogItem }
export type Profile = {
  name: string
  handle: string
  bio: string
  mood: Mood
  avatarId?: string
  coverId?: string
  backgroundId?: string
  theme: ThemeSettings
  visibility: BlockVisibility
  socials: SocialLink[]
  music: MusicItem[]
  trackOfDay?: string
}
export type ImageContext = ReadonlyMap<string, string>
