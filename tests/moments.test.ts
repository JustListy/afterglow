import { describe, expect, it } from 'vitest'
import { appleRequest, normalizeApple } from '../supabase/functions/_shared/itunes'
import { canPublish } from '../src/services/moments'
import { duplicateMusic } from '../src/services/music'

const track = { wrapperType: 'track', kind: 'song', trackId: 11, trackName: 'Moon',
  artistName: 'Night', collectionName: 'Sky', trackViewUrl: 'https://music.apple.com/us/album/sky?i=11',
  artworkUrl100: 'https://is1-ssl.mzstatic.com/image/test.jpg', trackTimeMillis: 88000 }
const manual = { manual: { title: 'Moon', artist: 'Night', url: 'https://example.org/moon' } }

describe('Moments catalog and publishing rules', () => {
  it('normalizes songs and keeps URLs constrained to the provider', () => {
    expect(normalizeApple(track, 'track')).toMatchObject({ externalId: '11', title: 'Moon', album: 'Sky', durationMs: 88000 })
    expect(normalizeApple({ ...track, kind: 'music-video' }, 'track')).toBeUndefined()
    expect(normalizeApple({ ...track, trackViewUrl: 'https://music.apple.com.example.org/a' }, 'track')).toBeUndefined()
    expect(normalizeApple({ ...track, artworkUrl100: 'https://example.org/a.jpg' }, 'track')?.artwork).toBeUndefined()
  })

  it('builds fixed upstream requests and escapes search text', () => {
    const url = appleRequest('search', 'US', { query: 'Joji & Night', kind: 'artist' })
    expect(url.origin).toBe('https://itunes.apple.com')
    expect(url.searchParams.get('term')).toBe('Joji & Night')
    expect(url.searchParams.get('entity')).toBe('musicArtist')
    expect(appleRequest('search', 'US', { query: 'Sky', kind: 'album' }).searchParams.get('entity')).toBe('album')
  })

  it('requires exactly the supported combinations of text, photo and track', () => {
    expect(canPublish('hello', false, manual)).toBe(true)
    expect(canPublish('hello', true, manual)).toBe(true)
    expect(canPublish('', true, manual)).toBe(true)
    expect(canPublish(' \t\n', false, manual)).toBe(false)
    expect(canPublish('hello', true)).toBe(false)
    expect(canPublish('a'.repeat(2001), false, manual)).toBe(false)
  })

  it('detects manual duplicates and preserves distinct versions by catalog id', () => {
    const existing = { id: '1', kind: 'track' as const, title: 'Moon', artist: 'Night', url: manual.manual.url }
    expect(duplicateMusic([existing], { ...existing, id: '2', title: 'moon' })).toBe(true)
    expect(duplicateMusic([existing], { ...existing, title: 'moon' })).toBe(false)
    expect(duplicateMusic([existing], { ...existing, id: '2', kind: 'album' })).toBe(false)
  })
})
