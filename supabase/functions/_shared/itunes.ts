export type Kind = 'track' | 'artist' | 'album'

const entities = { track: 'song', artist: 'musicArtist', album: 'album' }
export const kinds: Kind[] = ['track', 'artist', 'album']
export const numericId = /^[1-9][0-9]{0,17}$/

function value(input: unknown, max: number) {
  return typeof input === 'string' ? Array.from(input.trim()).slice(0, max).join('') || undefined : undefined
}

function appleUrl(input: unknown, artwork = false) {
  if (typeof input !== 'string' || input.length > 2048) return
  try {
    const url = new URL(input)
    const host = url.hostname
    const allowed = artwork ? /(^|[.])mzstatic[.]com$/.test(host)
      : ['itunes.apple.com', 'music.apple.com'].includes(host)
    if (url.protocol === 'https:' && allowed && !url.username && !url.password && !url.port) return url.href
  } catch { /* The catalog can omit malformed links. */ }
}

export function normalizeApple(row: Record<string, unknown>, kind: Kind) {
  if ((kind === 'track' && (row.wrapperType !== 'track' || row.kind !== 'song'))
      || (kind === 'album' && row.wrapperType !== 'collection')
      || (kind === 'artist' && row.wrapperType !== 'artist')) return
  const externalId = String(kind === 'track' ? row.trackId : kind === 'artist' ? row.artistId : row.collectionId)
  const title = value(kind === 'track' ? row.trackName : kind === 'artist' ? row.artistName : row.collectionName, 80)
  const artist = kind === 'artist' ? undefined : value(row.artistName, 80)
  const album = kind === 'track' ? value(row.collectionName, 200) : undefined
  const url = appleUrl(kind === 'track' ? row.trackViewUrl : kind === 'artist' ? row.artistLinkUrl : row.collectionViewUrl)
  const artwork = kind === 'artist' ? undefined : appleUrl(row.artworkUrl100, true)
  const durationMs = typeof row.trackTimeMillis === 'number' && Number.isInteger(row.trackTimeMillis)
    && row.trackTimeMillis > 0 && row.trackTimeMillis <= 86_400_000 ? row.trackTimeMillis : undefined
  if (!numericId.test(externalId) || !title || !url || (kind !== 'artist' && !artist)) return
  return { provider: 'itunes' as const, externalId, kind, title, artist, album, url, artwork, durationMs }
}
export type AppleItem = NonNullable<ReturnType<typeof normalizeApple>>

export function appleRequest(action: 'search' | 'lookup', country: string, options: { kind?: Kind; query?: string; ids?: string[] }) {
  const url = new URL(action, 'https://itunes.apple.com/')
  url.searchParams.set('country', /^[A-Z]{2}$/.test(country) ? country : 'US')
  if (action === 'search' && options.kind && options.query) {
    url.searchParams.set('media', 'music')
    url.searchParams.set('entity', entities[options.kind])
    url.searchParams.set('term', options.query)
    url.searchParams.set('limit', '16')
  } else if (action === 'lookup' && options.ids?.every((id) => numericId.test(id))) {
    url.searchParams.set('id', options.ids.join(','))
  }
  return url
}
