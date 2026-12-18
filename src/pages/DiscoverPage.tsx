import { useEffect, useState } from 'react'
import { ArrowUpRight, Search } from 'lucide-react'
import { GlassSkeleton } from '../components/GlassSkeleton'
import { Artwork } from '../components/Artwork'
import { Empty } from '../components/Empty'
import { discover, signedImages, type SearchCard } from '../services/cloud'
import type { ImageContext } from '../types/profile'

type Results = { cards: SearchCard[]; images: ImageContext; next?: string }
const pageSize = 12

export function DiscoverPage({ onProfile }: { onProfile: (handle: string) => void }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState('')
  const [results, setResults] = useState<Results>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const term = query.trim()

  useEffect(() => {
    if (term.length < 2) return
    let active = true
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError('')
      try {
        const cards = await discover(term, page)
        const visible = cards.slice(0, pageSize)
        const images = cards.some((card) => card.avatarId)
          ? await signedImages({ action: 'discover', query: term, after: page }).catch(() => new Map<string, string>())
          : new Map<string, string>()
        if (active) setResults({ cards: visible, images, next: cards.length > pageSize ? visible.at(-1)?.handle : undefined })
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : 'Поиск временно недоступен.')
      } finally { if (active) setLoading(false) }
    }, page ? 0 : 320)
    return () => { active = false; window.clearTimeout(timer) }
  }, [term, page, retry])

  return <>
    <div className="page-intro"><div><p className="eyebrow"><Search size={15} /> Публичные профили</p><h1>Найти пространство</h1></div></div>
    <section className="editor-card">
      <label className="field"><span>Имя или никнейм</span><input type="search" value={query} maxLength={41}
        onChange={(event) => { setQuery(event.target.value.replace(/^@/, '').slice(0, 40)); setPage(''); setResults(undefined); setError(''); setLoading(false) }} /></label>
      {term.length < 2 && <p className="muted">Введите хотя бы два символа.</p>}
      {term.length >= 2 && (loading || (!results && !error)) && <div className="glass-search-loading"><p role="status" className="muted">Ищем профили…</p><GlassSkeleton /></div>}
      {error && <div role="alert"><p className="error-text">{error}</p><button className="text-button" onClick={() => setRetry((value) => value + 1)}>Повторить поиск</button></div>}
      {term.length >= 2 && results && !loading && !error && <>
        {!results.cards.length && <Empty title="Профили не найдены" />}
        <ul className="discovery-list">{results.cards.map((card) => <li key={card.handle}><a href={`#/profile/${card.handle}`}
          onClick={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            event.preventDefault()
            onProfile(card.handle)
          }}>
          <Artwork seed={card.handle} url={card.avatarId ? results.images.get(card.avatarId) : undefined} />
          <span><strong>{card.name}</strong><small>@{card.handle}</small>{card.bio && <span>{card.bio}</span>}</span>
          <ArrowUpRight size={17} />
        </a></li>)}</ul>
        <div className="actions">
          {page && <button className="button secondary" onClick={() => { setPage(''); setResults(undefined) }}>К первым результатам</button>}
          {results.next && <button className="button secondary" onClick={() => { setPage(results.next!); setResults(undefined) }}>Следующая страница</button>}
        </div>
      </>}
    </section>
  </>
}
