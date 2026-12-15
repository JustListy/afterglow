import { createClient, FunctionsHttpError, type Session } from '@supabase/supabase-js'
import { z } from 'zod'
import { imageIds } from '../hooks/useImages'
import type { Profile } from '../types/profile'
import { validCloudHandle } from '../utils/validation'
import { profileSchema } from './profileRepository'

const endpoint = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
const bot = import.meta.env.VITE_TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || 'AfterglowMiniAppBot'
export const cloud = endpoint && key ? createClient(endpoint, key, {
  auth: { storage: typeof window === 'undefined' ? undefined : window.sessionStorage,
    storageKey: 'afterglow.cloud.session', detectSessionInUrl: false },
}) : undefined

function client() {
  if (!cloud) throw new Error('Облачное подключение пока не настроено.')
  return cloud
}

const envelope = z.object({
  profile: profileSchema, revision: z.number().int().positive(),
  isPublic: z.boolean(), imported: z.boolean(), createdAt: z.string(),
})
export type CloudProfile = z.infer<typeof envelope>
export type MediaScope = { action: 'mine' } | { action: 'public'; handle: string }
  | { action: 'discover'; query: string; after: string }
const titles = {
  invalid_telegram_launch: 'Данные запуска истекли или недоступны. Откройте Afterglow заново из Telegram.',
  launch_already_used: 'Этот запуск уже использован. Закройте Mini App и откройте его заново.',
  rate_limited: 'Слишком много попыток. Подождите минуту и откройте Mini App заново.',
  duplicate_music: 'Эта запись уже есть в коллекции.',
  music_rate: 'Слишком много запросов к каталогу. Попробуйте позже.',
  music_unavailable: 'Музыкальный каталог временно недоступен.',
  music_missing: 'Эта запись больше недоступна в каталоге.',
  invalid_moment: 'Добавьте трек и текст или фото, затем попробуйте снова.',
  invalid_track: 'Проверьте название, исполнителя и HTTPS-ссылку на трек.',
  moment_conflict: 'Момент изменился на другом устройстве. Обновите стену.',
  moment_rate: 'Подождите минуту перед публикацией следующего момента.',
  image_quota: 'Достигнут лимит загруженных изображений.',
  invalid_image: 'Поддерживаются корректные JPEG, PNG и WebP в пределах лимита.',
  account_unavailable: 'Аккаунт недоступен.',
  revision_conflict: 'Профиль изменился на другом устройстве. Скопируйте нужные правки и загрузите свежие данные.',
  username_taken: 'Этот никнейм уже занят.',
  already_imported: 'Локальные данные уже были перенесены.',
  identity_required: 'Сессия истекла. Войдите через Telegram заново.',
  image_unavailable: 'Одно из изображений недоступно. Загрузите его заново.',
} as Record<string, string>

function userError(code: string, fallback = 'Не удалось связаться с облаком. Попробуйте ещё раз.') {
  return new Error(titles[code] ?? fallback)
}

export async function invoke<T>(name: string, body: Record<string, unknown>, signal?: AbortSignal) {
  const { data, error } = await client().functions.invoke<T>(name, { body, signal })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const result = await error.context.json().catch(() => undefined)
      throw userError(result?.error, name === 'music-search' ? titles.music_unavailable : undefined)
    }
    throw userError('', name === 'music-search' ? titles.music_unavailable : undefined)
  }
  return data
}

export function telegramLink(handle?: string) {
  return `https://t.me/${bot}?startapp${handle && validCloudHandle(handle) ? `=profile_${handle.toLowerCase()}` : ''}`
}
export function webProfileLink(handle: string, current = window.location.href) {
  const url = new URL(current)
  url.search = ''
  url.hash = `/profile/${handle.toLowerCase()}`
  return url.href
}
export function profileFromLaunch(value?: string) {
  if (!value?.startsWith('profile_')) return
  const handle = value.slice('profile_'.length).toLowerCase()
  if (validCloudHandle(handle)) return `#/profile/${handle}`
}

export async function authenticateTelegram(initData: string) {
  if (!initData) throw userError('invalid_telegram_launch')
  const launch = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(initData))
  const marker = Array.from(new Uint8Array(launch), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const auth = client().auth
  if (sessionStorage.getItem('afterglow.cloud.launch') === marker) {
    const cached = await auth.getSession()
    if (cached.data.session) return cached.data.session
  }
  await auth.signOut({ scope: 'local' })
  const credentials = z.object({ access_token: z.string(), refresh_token: z.string() })
    .parse(await invoke('telegram-session', { initData }))
  const { data, error } = await auth.setSession(credentials)
  if (error || !data.session) throw userError('identity_required')
  sessionStorage.setItem('afterglow.cloud.launch', marker)
  return data.session
}

export async function signOut() {
  const { error } = await client().auth.signOut({ scope: 'local' })
  sessionStorage.removeItem('afterglow.cloud.launch')
  if (error) throw userError('')
}

export async function loadMine() {
  const { data, error } = await client().rpc('afterglow_my_profile')
  if (error) throw userError(error.message)
  return data?.deleting ? 'deleting' as const : data ? envelope.parse(data) : undefined
}
export async function loadPublic(handle: string) {
  const { data, error } = await client().rpc('afterglow_public_profile', { handle })
  if (error) throw userError(error.message)
  if (data?.status === 'ok') return { status: 'ok' as const, profile: profileSchema.parse(data.profile) }
  return { status: data?.status === 'private' ? 'private' as const : 'missing' as const }
}
export async function usernameAvailable(handle: string) {
  if (!validCloudHandle(handle)) return false
  const { data, error } = await client().rpc('afterglow_username_available', { handle })
  if (error) throw userError(error.message)
  return data === true
}

export async function signedImages(scope: MediaScope) {
  const result = await invoke<{ images: [string, string][] }>('profile-media', scope)
  return new Map(result?.images ?? [])
}

async function uploadImage(kind: string, blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let raw = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  }
  const response = await invoke<{ path: string }>('profile-media', { action: 'upload', kind, image: btoa(raw) })
  if (!response?.path) throw userError('')
  return response.path
}

export async function saveCloud(
  profile: Profile, previous: CloudProfile | undefined, isPublic: boolean,
  images: ReadonlyMap<string, Blob> = new Map(), importLocal = false,
) {
  const checked = profileSchema.parse(profile)
  const paths = new Map<string, string>()
  try {
    for (const id of imageIds(checked)) {
      const blob = images.get(id)
      if (blob) {
        const kind = id === checked.avatarId ? 'avatar' : id === checked.coverId ? 'cover'
          : id === checked.backgroundId ? 'background' : 'artwork'
        paths.set(id, await uploadImage(kind, blob))
      }
    }
    function replace(value?: string) {
      if (!value) return
      return paths.get(value) ?? (value.includes('/') ? value : undefined)
    }
    const payload = {
      ...checked, avatarId: replace(checked.avatarId), coverId: replace(checked.coverId),
      backgroundId: replace(checked.backgroundId),
      music: checked.music.map((item) => ({ ...item, imageId: replace(item.imageId) })),
    }
    const { data, error } = await client().rpc('afterglow_save_profile', {
      payload, expected_revision: previous?.revision ?? 0, make_public: isPublic, import_local: importLocal,
    })
    if (error) throw userError(error.message, error.code === '23505' ? titles.username_taken : undefined)
    const saved = envelope.parse(data)
    if (previous) {
      const unused = imageIds(previous.profile).filter((id) => !imageIds(saved.profile).includes(id))
      if (unused.length) await cleanup(unused)
    }
    return saved
  } catch (error) {
    if (paths.size) await cleanup([...paths.values()])
    throw error
  }
}

function cleanup(paths: string[]) {
  // The service checks current references before removing files, even if a write's response was interrupted.
  return invoke('profile-media', { action: 'cleanup', paths }).catch(() => undefined)
}
const card = z.object({ handle: z.string(), name: z.string(), bio: z.string(), avatarId: z.string().nullable().optional() })
export type SearchCard = z.infer<typeof card>
export async function discover(query: string, after: string) {
  const { data, error } = await client().rpc('afterglow_discover', { query, after_handle: after })
  if (error) throw userError(error.message)
  return z.array(card).parse(data)
}
export async function removeAccount(confirmation: string) {
  await invoke('delete-account', { confirmation })
  await signOut().catch(() => undefined)
}

export function onSessionChange(callback: (session: Session | null) => void) {
  return cloud?.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED') callback(session)
  }).data.subscription
}
