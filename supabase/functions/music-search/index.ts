import { adminClient, currentUser, handler, HttpError, json } from '../_shared/http.ts'
import { appleRequest, kinds, normalizeApple, numericId, type AppleItem, type Kind } from '../_shared/itunes.ts'

type Portrait = { url: string; file: string; license: string; licenseUrl: string; credit: string }
const country = Deno.env.get('AFTERGLOW_ITUNES_COUNTRY') ?? 'US'
const agent = 'Afterglow/0.3 (https://github.com/JustListy/afterglow)'
const cache = new Map<string, { expires: number; value: unknown }>()
const inFlight = new Map<string, Promise<unknown>>()

async function cached<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value as T
  const pending = inFlight.get(key)
  if (pending) return pending as Promise<T>
  const promise = loader().then((value) => {
    if (cache.size >= 100) {
      const oldest = cache.keys().next().value
      if (oldest) cache.delete(oldest)
    }
    cache.set(key, { expires: Date.now() + 60_000, value })
    return value
  }).finally(() => inFlight.delete(key))
  inFlight.set(key, promise)
  return promise
}

async function get(url: URL, timeout = 5500) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: {
    Accept: 'application/json', 'User-Agent': agent, 'Api-User-Agent': agent,
  } })
  if (response.status === 429) throw new HttpError(429, 'music_rate')
  if (!response.ok) throw new HttpError(502, 'music_unavailable')
  return response.json()
}

async function results(url: URL, kind?: Kind): Promise<AppleItem[]> {
  const data = await get(url)
  const unique = new Map<string, AppleItem>()
  if (Array.isArray(data.results)) for (const row of data.results) {
    if (!row || typeof row !== 'object') continue
    for (const category of kind ? [kind] : kinds) {
      const item = normalizeApple(row, category)
      if (item) unique.set(`${category}:${item.externalId}`, item)
    }
  }
  return [...unique.values()]
}

function plain(value: unknown) {
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 300) : ''
}

async function findPortrait(id: string): Promise<Portrait | undefined> {
  const query = new URL('https://query.wikidata.org/sparql')
  query.searchParams.set('format', 'json')
  query.searchParams.set('query', 'SELECT ?artist (SAMPLE(?picture) AS ?image) WHERE { ?artist wdt:P2850 "' + id + '". OPTIONAL { ?artist wdt:P18 ?picture. } } GROUP BY ?artist LIMIT 2')
  const entities = (await get(query)).results?.bindings
  const image = entities?.length === 1 && entities[0]?.image?.value
  if (typeof image !== 'string' || !/^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\//.test(image)) return
  const title = decodeURIComponent(image.slice(image.lastIndexOf('/') + 1))
  const api = new URL('https://commons.wikimedia.org/w/api.php')
  api.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo',
    titles: `File:${title}`, iiprop: 'url|extmetadata|mime', iiurlwidth: '240' }).toString()
  const info = (await get(api)).query?.pages?.[0]?.imageinfo?.[0]
  const metadata = info?.extmetadata
  const license = metadata?.LicenseShortName?.value
  const url = info?.thumburl
  const file = info?.descriptionurl
  const licenseSource = metadata?.LicenseUrl?.value ?? (license === 'Public domain' ? 'https://creativecommons.org/publicdomain/mark/1.0/' : '')
  const licenseUrl = typeof licenseSource === 'string'
    ? licenseSource.replace(/^http:\/\/creativecommons\.org\//, 'https://creativecommons.org/') : ''
  const credit = plain(metadata?.Artist?.value)
  if (typeof license !== 'string' || !/^(CC BY(-SA)? [234]\.\d|CC0|Public domain)$/.test(license)
    || !['image/jpeg', 'image/png', 'image/webp'].includes(info?.mime)
    || !/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(url) || !/^https:\/\/commons\.wikimedia\.org\//.test(file)
    || !/^https:\/\/creativecommons\.org\//.test(licenseUrl)
    || (!credit && /^CC BY/.test(license))) return
  return { url, file, license, licenseUrl, credit }
}

Deno.serve(handler(async (req) => {
  const body = await json(req)
  const { action, kind } = body ?? {}
  const user = await currentUser(req)
  if (action !== 'lookup' && action !== 'portrait' && !user) throw new HttpError(401, 'identity_required')
  const admin = adminClient()

  async function quota(type: string) {
    const { data, error } = await admin.rpc('afterglow_music_quota', { owner: user?.id ?? null, request_type: type })
    if (error) throw error
    if (!data) throw new HttpError(429, 'music_rate')
  }

  if (action === 'portrait') {
    const id = body.externalId
    if (typeof id !== 'string' || !numericId.test(id)) throw new HttpError(400, 'invalid_music')
    const portrait = await cached(`portrait:${id}`, async () => {
      await quota('portrait')
      return findPortrait(id).catch(() => undefined)
    })
    return { portrait }
  }

  if (action === 'search') {
    const query = typeof body.query === 'string' ? body.query.trim().replace(/\s+/g, ' ') : ''
    if (!kinds.includes(kind) || query.length < 2 || query.length > 100 || [...query].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
      throw new HttpError(400, 'invalid_music')
    }
    const items = await cached(`search:${kind}:${query.toLowerCase()}`, async () => {
      await quota('search')
      return results(appleRequest('search', country, { kind, query }), kind)
    })
    return { items }
  }

  if (action !== 'lookup' && action !== 'pin') throw new HttpError(400, 'invalid_music')
  const supplied = action === 'pin' ? [body.externalId] : body.ids
  if (!Array.isArray(supplied) || supplied.length < 1 || supplied.length > 24
      || !supplied.every((id) => typeof id === 'string' && numericId.test(id))) throw new HttpError(400, 'invalid_music')
  const ids = [...new Set<string>(supplied)].sort()
  const items = await cached(`lookup:${ids.join(',')}`, async () => {
    await quota('lookup')
    return results(appleRequest('lookup', country, { ids }))
  })
  if (action === 'lookup') return { items }
  const item = items.find((result) => result.kind === kind && result.externalId === ids[0])
  if (!item) throw new HttpError(404, 'music_missing')
  const { data, error } = await admin.from('music_catalog').upsert({
    provider: item.provider, external_id: item.externalId, type: item.kind, title: item.title,
    artist_name: item.artist ?? null, album_name: item.album ?? null, external_url: item.url,
    duration_ms: item.durationMs ?? null, updated_at: new Date().toISOString(),
  }, { onConflict: 'provider,type,external_id' }).select('id').single()
  if (error) throw error
  return { item: { ...item, id: data.id } }
}))
