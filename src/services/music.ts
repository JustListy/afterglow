import { z } from 'zod'
import { resultSchema, type MusicResult, type CatalogItem } from '../types/music'
import type { Kind, MusicItem } from '../types/profile'
import { cloud, invoke } from './cloud'
import { httpsUrl } from '../utils/validation'

type Portrait = { url: string; file: string; license: string; licenseUrl: string; credit: string }
const live = new Map<string, MusicResult>()
const requests = new Map<string, Promise<MusicResult | undefined>>()
const portraits = new Map<string, Promise<Portrait | undefined>>()
let queue = new Map<string, { item: CatalogItem; resolve: (item?: MusicResult) => void }>()
let timer: number | undefined
const key = (item: CatalogItem) => `${item.kind}:${item.externalId}`

function remember(item: MusicResult) {
  if (live.size >= 250) {
    const oldest = live.keys().next().value
    if (oldest) live.delete(oldest)
  }
  live.set(key(item), item)
}

async function flush() {
  const batch = queue
  queue = new Map()
  timer = undefined
  const records = [...batch.values()]
  for (let from = 0; from < records.length; from += 24) {
    const chunk = records.slice(from, from + 24)
    try {
      const result = await invoke('music-search', { action: 'lookup', ids: chunk.map(({ item }) => item.externalId) })
      const items = z.object({ items: z.array(resultSchema) }).parse(result).items
      items.forEach(remember)
      chunk.forEach(({ item, resolve }) => resolve(live.get(key(item))))
    } catch {
      chunk.forEach(({ resolve }) => resolve())
    }
  }
}

function lookup(item: CatalogItem): Promise<MusicResult | undefined> {
  if (item.provider !== 'itunes' || !cloud) return Promise.resolve(undefined)
  const identity = key(item)
  const hit = live.get(identity)
  if (hit) return Promise.resolve(hit)
  const active = requests.get(identity)
  if (active) return active
  const promise = new Promise<MusicResult | undefined>((resolve) => {
    queue.set(identity, { item, resolve })
    timer ??= window.setTimeout(() => { void flush() }, 60)
  }).finally(() => requests.delete(identity))
  requests.set(identity, promise)
  return promise
}

async function get(kind: Kind, externalId: string) {
  const result = await invoke('music-search', { action: 'lookup', ids: [externalId] })
  return z.object({ items: z.array(resultSchema) }).parse(result).items.find((item) => item.kind === kind)
}

async function search(kind: Kind, query: string, signal?: AbortSignal) {
  const result = await invoke('music-search', { action: 'search', kind, query }, signal)
  const items = z.object({ items: z.array(resultSchema) }).parse(result).items
  if (!signal?.aborted) items.forEach(remember)
  return items
}

export const musicService = {
  searchTracks: (query: string, signal?: AbortSignal) => search('track', query, signal),
  searchArtists: (query: string, signal?: AbortSignal) => search('artist', query, signal),
  searchAlbums: (query: string, signal?: AbortSignal) => search('album', query, signal),
  getTrack: (id: string) => get('track', id),
  getArtist: (id: string) => get('artist', id),
  getAlbum: (id: string) => get('album', id),
  lookup,
  async pin(item: MusicResult) {
    if (item.id) return item
    const result = await invoke('music-search', { action: 'pin', kind: item.kind, externalId: item.externalId })
    const saved = z.object({ item: resultSchema.required({ id: true }) }).parse(result).item
    remember(saved)
    return saved
  },
  portrait(externalId: string) {
    const active = portraits.get(externalId)
    if (active) return active
    if (portraits.size >= 100) portraits.clear()
    const promise = invoke<{ portrait?: Portrait }>('music-search', { action: 'portrait', externalId })
      .then((data) => data?.portrait).catch(() => { portraits.delete(externalId); return undefined })
    portraits.set(externalId, promise)
    return promise
  },
}

export function duplicateMusic(items: MusicItem[], candidate: MusicItem) {
  const normalize = (value?: string) => value?.trim().normalize('NFKC').toLocaleLowerCase() ?? ''
  return items.some((item) => item.id !== candidate.id && item.kind === candidate.kind && (
    (item.catalog && candidate.catalog && item.catalog.provider === candidate.catalog.provider
      && item.catalog.externalId === candidate.catalog.externalId)
    || (httpsUrl(item.url) && httpsUrl(item.url) === httpsUrl(candidate.url))
    || (!item.catalog && !candidate.catalog && normalize(item.title) === normalize(candidate.title)
      && normalize(item.artist) === normalize(candidate.artist))
  ))
}
