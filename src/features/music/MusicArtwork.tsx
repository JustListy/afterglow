import { useEffect, useState } from 'react'
import { AudioLines, Disc3, UserRound } from 'lucide-react'
import type { CatalogItem, MusicResult } from '../../types/music'
import { musicService } from '../../services/music'
import { openMusicLink } from '../../services/telegram'

type Portrait = Awaited<ReturnType<typeof musicService.portrait>>

export function AppleStoreLink({ href }: { href: string }) {
  return <a className="apple-store-link" href={href} target="_blank" rel="noreferrer"
    onClick={(event) => openMusicLink(event, href)}>
    <img src="https://marketing.services.apple/api/storage/images/64e3de01fe821600071349d4/en-us-large%401x.png"
      height={30} alt="Открыть в iTunes Store" loading="lazy" />
  </a>
}

function artworkTone(image: HTMLImageElement): string | undefined {
  // Already loaded images only. A cross-origin image may render normally but
  // canvas access is restricted; in that case keep the active theme accent.
  try {
    const source = new URL(image.currentSrc, window.location.href)
    if (source.origin !== window.location.origin && source.protocol !== 'data:' && !image.crossOrigin) return undefined
    const sample = document.createElement('canvas')
    sample.width = 6
    sample.height = 6
    const context = sample.getContext('2d', { willReadFrequently: true })
    if (!context) return
    context.drawImage(image, 0, 0, 6, 6)
    const pixels = context.getImageData(0, 0, 6, 6).data
    const colors = new Map<string, { count: number; red: number; green: number; blue: number }>()
    for (let index = 0; index < pixels.length; index += 4) {
      const [red, green, blue, alpha] = pixels.subarray(index, index + 4)
      if (alpha < 200 || Math.max(red, green, blue) < 20) continue
      const bucket = [red, green, blue].map((channel) => Math.floor(channel / 64)).join(':')
      const entry = colors.get(bucket) ?? { count: 0, red: 0, green: 0, blue: 0 }
      entry.count += 1; entry.red += red; entry.green += green; entry.blue += blue
      colors.set(bucket, entry)
    }
    const dominant = [...colors.values()].sort((a, b) => b.count - a.count)[0]
    if (!dominant) return
    const values = [dominant.red, dominant.green, dominant.blue].map((channel) => Math.round(channel / dominant.count))
    return `rgb(${values.join(' ')})`
  } catch { return undefined }
}

export function MusicArtwork({ item, offer = false, onTone }: {
  item: CatalogItem | MusicResult; offer?: boolean; onTone?: (tone: string | undefined) => void
}) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(false)
  const [lookup, setLookup] = useState<{ key: string; url?: string }>()
  const [portrait, setPortrait] = useState<{ key: string; value: Portrait }>()
  const [loaded, setLoaded] = useState('')
  const [broken, setBroken] = useState('')
  const identity = `${item.provider}:${item.kind}:${item.externalId}`
  const artist = item.kind === 'artist'
  const rawArt = 'artwork' in item ? item.artwork : undefined
  const credit = portrait?.key === identity ? portrait.value : undefined
  const url = artist ? credit?.url : offer ? rawArt ?? (lookup?.key === identity ? lookup.url : undefined) : undefined
  const Icon = artist ? UserRound : item.kind === 'album' ? Disc3 : AudioLines

  useEffect(() => {
    if (!element) return
    if (typeof IntersectionObserver === 'undefined') {
      const timer = setTimeout(() => setVisible(true), 0)
      return () => window.clearTimeout(timer)
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      setVisible(true)
      observer.disconnect()
    }, { rootMargin: '180px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])

  useEffect(() => {
    if (!visible || item.provider !== 'itunes') return
    let active = true
    if (artist) {
      void musicService.portrait(item.externalId).then((value) => {
        if (active) setPortrait({ key: identity, value })
      })
    } else if (offer && !rawArt) {
      void musicService.lookup(item).then((value) => {
        if (active) setLookup({ key: identity, url: value?.artwork })
      })
    }
    return () => { active = false }
  }, [artist, identity, item, offer, rawArt, visible])

  return <div ref={setElement} className={`music-artwork${artist ? ' artist-artwork' : ''}`}>
    <div className={`music-artwork-frame${url && loaded !== url && broken !== url ? ' artwork-loading' : ''}`}>
      <Icon size={22} aria-hidden="true" />
      {url && visible && broken !== url && <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
        onLoad={(event) => {
          setLoaded(url)
          if (onTone) onTone(artworkTone(event.currentTarget))
        }} onError={() => { setBroken(url); onTone?.(undefined) }} data-loaded={loaded === url} />}
    </div>
    {credit && url && loaded === url && <div className="artwork-credit">
      <a href={credit.file} target="_blank" rel="noreferrer">{credit.credit || 'Wikimedia Commons'}</a>
      <a href={credit.licenseUrl} target="_blank" rel="noreferrer">{credit.license}</a>
    </div>}
  </div>
}
