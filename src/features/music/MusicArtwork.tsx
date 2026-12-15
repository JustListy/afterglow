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

export function MusicArtwork({ item, offer = false }: { item: CatalogItem | MusicResult; offer?: boolean }) {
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
        onLoad={() => setLoaded(url)} onError={() => setBroken(url)} data-loaded={loaded === url} />}
    </div>
    {credit && url && loaded === url && <div className="artwork-credit">
      <a href={credit.file} target="_blank" rel="noreferrer">{credit.credit || 'Wikimedia Commons'}</a>
      <a href={credit.licenseUrl} target="_blank" rel="noreferrer">{credit.license}</a>
    </div>}
  </div>
}
