import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { GlassSkeleton } from '../../components/GlassSkeleton'
import { feedback } from '../../services/telegram'
import { Dialog } from '../../components/Dialog'
import { Empty } from '../../components/Empty'
import { musicService } from '../../services/music'
import type { MusicChoice, MusicResult } from '../../types/music'
import type { Kind, MusicItem } from '../../types/profile'
import { httpsUrl, limits } from '../../utils/validation'
import { labels } from './ItemForm'
import { AppleStoreLink, MusicArtwork } from './MusicArtwork'

const categories: Kind[] = ['track', 'artist', 'album']
const searches = { track: musicService.searchTracks, artist: musicService.searchArtists, album: musicService.searchAlbums }
const minQuery = 2
type SearchState = { key: string; items?: MusicResult[]; error?: string }
type Source = 'search' | 'collection' | 'manual'

function recent(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string').slice(0, 6) : []
  } catch { return [] }
}

function saveRecent(key: string, values: string[]) {
  try { localStorage.setItem(key, JSON.stringify(values)) } catch { /* Browsers may restrict storage. */ }
}

export function duration(ms?: number) {
  if (!ms) return ''
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function MusicPicker({ start = 'track', allKinds, collection, account, onClose, onChoose }: {
  start?: Kind; allKinds?: boolean; collection?: MusicItem[]; account: string
  onClose: () => void; onChoose: (choice: MusicChoice) => Promise<void> | void
}) {
  const historyKey = `afterglow.music.history.${account}`
  const [history, setHistory] = useState(() => recent(historyKey))
  const [kind, setKind] = useState(start)
  const [source, setSource] = useState<Source>('search')
  const [query, setQuery] = useState('')
  const [data, setData] = useState<SearchState>()
  const [attempt, setAttempt] = useState(0)
  const [manual, setManual] = useState({ title: '', artist: '', url: '' })
  const [busy, setBusy] = useState(false)
  const [chooseError, setChooseError] = useState('')
  const term = query.trim().replace(/\s+/g, ' ')
  const searchKey = `${kind}:${term}:${attempt}`
  const result = data?.key === searchKey ? data : undefined

  useEffect(() => {
    if (source !== 'search' || term.length < minQuery) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void searches[kind](term, controller.signal).then((items) => {
        if (controller.signal.aborted) return
        setData({ key: searchKey, items })
        const next = [term, ...recent(historyKey).filter((entry) => entry.toLowerCase() !== term.toLowerCase())].slice(0, 6)
        saveRecent(historyKey, next)
        setHistory(next)
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setData({ key: searchKey, error: error instanceof Error ? error.message : 'Поиск не удался.' })
      })
    }, 400)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [historyKey, kind, searchKey, source, term])

  async function choose(choice: MusicChoice) {
    if (busy) return
    setChooseError('')
    setBusy(true)
    try {
      const selected = choice.catalog ? { catalog: await musicService.pin(choice.catalog) } : choice
      await onChoose(selected)
      feedback()
      onClose()
    } catch (error) { setChooseError(error instanceof Error ? error.message : 'Запись не удалось выбрать.') }
    finally { setBusy(false) }
  }

  function changeSource(next: Source) { setSource(next); setChooseError('') }

  const tracks = collection?.filter((item) => item.kind === 'track') ?? []

  return <Dialog title="Выбрать музыку" onClose={onClose} busy={busy}>
    <div className="form-stack music-picker">
      <nav className="segments" aria-label="Источник музыки">
        <button type="button" disabled={busy} aria-pressed={source === 'search'} onClick={() => changeSource('search')}>Поиск</button>
        {collection && <button type="button" disabled={busy} aria-pressed={source === 'collection'} onClick={() => changeSource('collection')}>Моя музыка</button>}
        {kind === 'track' && <button type="button" disabled={busy} aria-pressed={source === 'manual'} onClick={() => changeSource('manual')}>Ввести вручную</button>}
      </nav>
      {source === 'search' && <>
        {allKinds && <nav className="segments" aria-label="Категория поиска">
          {categories.map((category) => <button type="button" key={category} disabled={busy}
            aria-pressed={kind === category} onClick={() => { setKind(category); setChooseError('') }}>{labels[category].plural}</button>)}
        </nav>}
        <label className="field"><span><Search size={15} /> Поиск музыки</span>
          <input type="search" autoFocus maxLength={100} disabled={busy} value={query}
            placeholder="Название трека или имя исполнителя" onChange={(event) => setQuery(event.target.value)} />
        </label>
        {term.length < minQuery && history.length > 0 && <div className="music-history">
          <div className="section-heading"><span>Недавние запросы</span><button type="button" className="text-button"
            onClick={() => { setHistory([]); saveRecent(historyKey, []) }}>Очистить</button></div>
          <div className="actions">{history.map((entry) => <button type="button" key={entry} className="button secondary" onClick={() => setQuery(entry)}>{entry}</button>)}</div>
        </div>}
        {term.length >= minQuery && !result && <div className="glass-search-loading"><p className="muted" role="status">Ищем музыку…</p><GlassSkeleton /></div>}
        {result?.error && <div role="alert"><p className="error-text">{result.error}</p>
          <button type="button" className="button secondary" onClick={() => setAttempt((value) => value + 1)}>Повторить поиск</button></div>}
        {result?.items?.length === 0 && <Empty title="Ничего не найдено. Попробуй другое название" />}
        {!!result?.items?.length && <ul className="music-results">
          {result.items.map((item) => <li key={item.externalId} className="music-result">
            <MusicArtwork item={item} offer={item.kind !== 'artist'} />
            <div className="music-result-meta"><strong>{item.title}</strong>
              <span>{[item.artist, item.album, duration(item.durationMs)].filter(Boolean).join(' · ')}</span>
              <AppleStoreLink href={item.url} />
            </div>
            <button className="button secondary" disabled={busy} type="button" aria-label={`Выбрать ${item.title}`}
              onClick={() => { void choose({ catalog: item }) }}>Выбрать</button>
          </li>)}
        </ul>}
      </>}
      {source === 'collection' && (tracks.length ? <ul className="music-results">
        {tracks.map((item) => <li className="music-result" key={item.id}>
          {item.catalog && <MusicArtwork item={item.catalog} />}
          <div className="music-result-meta"><strong>{item.title}</strong><span>{item.artist}</span></div>
          <button className="button secondary" type="button" disabled={busy} aria-label={`Выбрать ${item.title}`} onClick={() => {
            if (item.catalog) void choose({ catalog: item.catalog })
            else if (item.artist && item.url && httpsUrl(item.url)) void choose({ manual: { title: item.title, artist: item.artist, url: item.url } })
            else { setManual({ title: item.title, artist: item.artist ?? '', url: item.url ?? '' }); changeSource('manual') }
          }}>Выбрать</button>
        </li>)}
      </ul> : <Empty title="Треков в коллекции пока нет" />)}
      {source === 'manual' && <form className="form-stack" onSubmit={(event) => {
        event.preventDefault()
        const url = httpsUrl(manual.url)
        if (!manual.title.trim() || !manual.artist.trim() || !url) {
          setChooseError('Укажите название, исполнителя и корректную HTTPS-ссылку.')
          return
        }
        void choose({ manual: { title: manual.title.trim(), artist: manual.artist.trim(), url } })
      }}>
        <label className="field">Название трека<input required maxLength={limits.title} value={manual.title}
          onChange={(event) => setManual({ ...manual, title: event.target.value })} /></label>
        <label className="field">Исполнитель<input required maxLength={limits.artist} value={manual.artist}
          onChange={(event) => setManual({ ...manual, artist: event.target.value })} /></label>
        <label className="field">HTTPS-ссылка на трек<input type="url" required maxLength={limits.url} value={manual.url}
          onChange={(event) => setManual({ ...manual, url: event.target.value })} /></label>
        <button className="button primary" disabled={busy}>Выбрать трек</button>
      </form>}
      {busy && <p className="muted" role="status">Выбираем запись…</p>}
      {chooseError && <p className="error-text" role="alert">{chooseError}</p>}
    </div>
  </Dialog>
}
