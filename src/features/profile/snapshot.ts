import { demoProfile } from './defaults'
import { publicProfileSchema } from '../../services/profileRepository'
import type { Profile } from '../../types/profile'
import { validHandle } from '../../utils/validation'

export const maxShareLength = 8000

export function publicSnapshot(profile: Profile, includeMusic: boolean, includeSocials: boolean): Profile {
  const music = includeMusic ? profile.music.filter((item) => {
    if (item.kind === 'track') return profile.visibility.track && item.id === profile.trackOfDay
    return profile.visibility[item.kind]
  }) : []
  return publicProfileSchema.parse({
    name: profile.name, handle: profile.handle, bio: profile.bio, mood: profile.mood,
    theme: profile.theme, visibility: profile.visibility, trackOfDay: profile.trackOfDay,
    music, socials: includeSocials ? profile.socials : [],
  })
}

export function shareUrl(currentUrl: string, profile: Profile) {
  const url = new URL(currentUrl)
  url.search = ''
  const data = new TextEncoder().encode(JSON.stringify(publicSnapshot(profile, true, true)))
  const payload = btoa(Array.from(data, (byte) => String.fromCharCode(byte)).join(''))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  url.hash = `/profile/${profile.handle}~${payload}`
  if (url.href.length > maxShareLength) throw new Error('Ссылка слишком длинная. Исключите музыку или социальные ссылки и попробуйте ещё раз.')
  return url.href
}

export function decodeSnapshot(hash: string): Profile | undefined {
  if (hash.length > maxShareLength || !hash.startsWith('#/profile/')) return
  const [handle, payload, extra] = hash.slice('#/profile/'.length).split('~')
  if (!validHandle(handle) || extra !== undefined) return
  if (payload === undefined) return handle === 'void' ? demoProfile() : undefined
  if (!/^[a-z\d_-]+$/i.test(payload)) return
  try {
    const binary = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    const profile = publicProfileSchema.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
    if (profile.handle === handle) return publicSnapshot(profile, true, true)
  } catch { /* The public page displays a recoverable link error. */ }
}
