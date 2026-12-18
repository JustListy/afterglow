import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, AudioLines, Ellipsis, Link2, Pencil, Plus, Trash2 } from 'lucide-react'
import { Artwork } from '../../components/Artwork'
import { Dialog } from '../../components/Dialog'
import { Empty } from '../../components/Empty'
import { ImageInput, useBlobUrl } from '../../components/ImageInput'
import { MusicArtwork, AppleStoreLink } from '../music/MusicArtwork'
import { MusicPicker } from '../music/MusicPicker'
import { canPublish, loadMoment, loadWall, momentImages, momentLink, removeMoment, saveMoment, wallPageSize,
  type Moment, type MomentImages, type Visibility } from '../../services/moments'
import { openMusicLink } from '../../services/telegram'
import type { CatalogItem, MusicChoice } from '../../types/music'
import type { Profile } from '../../types/profile'
import { themeStyle } from '../../themes/themes'

const momentDate = new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeStyle: 'short' })
type Author = { profile: Profile; avatar?: string; isPublic: boolean; account: string }
type Notify = (message: string) => void

function TrackCard({ track, preview = false }: { track: CatalogItem; preview?: boolean }) {
  const offer = track.provider === 'itunes' && !preview
  const identity = `${track.provider}:${track.externalId}`
  const [artworkColor, setArtworkColor] = useState<{ identity: string; tone?: string }>()
  const tone = artworkColor?.identity === identity ? artworkColor.tone : undefined
  return <div className="moment-track" style={tone ? { '--artwork-tone': tone } as CSSProperties : undefined}>
    <MusicArtwork item={track} offer={offer} onTone={offer ? (color) => setArtworkColor({ identity, tone: color }) : undefined} />
    <div className="music-result-meta"><strong>{track.title}</strong>
      <span>{[track.artist, track.album].filter(Boolean).join(' · ')}</span>
      {track.provider === 'manual' && <small>Добавлено вручную</small>}
    </div>
    {!preview && (offer ? <AppleStoreLink href={track.url} /> : <a className="icon-button" href={track.url}
      target="_blank" rel="noreferrer" aria-label="Открыть трек в музыкальном сервисе"
      onClick={(event) => openMusicLink(event, track.url)}><ArrowUpRight size={19} /></a>)}
  </div>
}

function MomentCard({ moment, media, onEdit, onDelete, notify, refresh, open }: {
  moment: Moment; media?: MomentImages; onEdit?: () => void; onDelete?: () => void; notify: Notify
  refresh: () => void; open: (hash: string) => void
}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(momentLink(moment.id))
      notify('Ссылка скопирована.')
    } catch { notify('Скопируйте ссылку из адресной строки после открытия момента.') }
  }
  function follow(event: React.MouseEvent<HTMLAnchorElement>, hash: string) {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    open(hash)
  }
  const authorHash = `#/profile/${moment.author.handle}`
  const postHash = `#/post/${moment.id}`
  return <article className="moment-card" style={themeStyle(moment.author.theme)}>
    <header className="moment-header">
      <Artwork seed={moment.author.handle} url={media?.avatar} />
      <div className="moment-author"><a href={authorHash} onClick={(event) => follow(event, authorHash)}>{moment.author.name}</a>
        <span>@{moment.author.handle}</span>
      </div>
      <details className="moment-menu">
        <summary className="icon-button" aria-label="Действия с публикацией"><Ellipsis size={20} /></summary>
        <div className="moment-menu-panel" onClick={(event) => { event.currentTarget.closest('details')?.removeAttribute('open') }}>
          <button type="button" onClick={() => { void copy() }}><Link2 size={15} /> Копировать ссылку</button>
          {moment.owned && onEdit && <button type="button" onClick={onEdit}><Pencil size={15} /> Редактировать</button>}
          {moment.owned && onDelete && <button type="button" onClick={onDelete}><Trash2 size={15} /> Удалить</button>}
        </div>
      </details>
    </header>
    <div className="moment-byline">
      <a href={postHash} onClick={(event) => follow(event, postHash)}>
        <time dateTime={moment.createdAt}>{momentDate.format(new Date(moment.createdAt))}</time></a>
      {moment.updatedAt !== moment.createdAt && <span>Изменено</span>}
      {moment.owned && moment.visibility === 'private' && <span>Только для себя</span>}
    </div>
    {moment.content && <p className="moment-content">{moment.content}</p>}
    {moment.hasImage && (media?.photo ? <img className="moment-photo" src={media.photo}
      alt="Фотография момента" loading="lazy" decoding="async" onError={refresh} />
      : <div className="moment-photo-placeholder" aria-label="Фотография загружается" />)}
    <TrackCard track={moment.track} />
  </article>
}

function readDraft(key: string) {
  try { return localStorage.getItem(key)?.slice(0, 2000) }
  catch { return undefined }
}

function writeDraft(key: string, content?: string) {
  try {
    if (content === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, content)
  }
  catch { /* The editor remains available without device storage. */ }
}

function MomentEditor({ author, previous, previousPhoto, onClose, done }: {
  author: Author; previous?: Moment; previousPhoto?: string; onClose: () => void; done: () => void
}) {
  const draftKey = `afterglow.moment.draft.${author.account}${previous ? `.${previous.id}` : ''}`
  const [content, setContent] = useState(() => readDraft(draftKey) ?? previous?.content ?? '')
  const [music, setMusic] = useState<MusicChoice | undefined>(() => previous ? { catalog: previous.track } : undefined)
  const [photo, setPhoto] = useState<Blob | null>()
  const [visibility, setVisibility] = useState<Visibility>(previous?.visibility ?? (author.isPublic ? 'public' : 'private'))
  const [picking, setPicking] = useState(false)
  const [preview, setPreview] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [id] = useState(() => previous?.id ?? crypto.randomUUID())
  const url = useBlobUrl(photo ?? undefined)
  const image = photo === undefined ? previousPhoto : url
  const hasImage = Boolean(photo || (photo === undefined && previous?.hasImage))
  const valid = canPublish(content, hasImage, music)
  const track: CatalogItem | undefined = music?.catalog ?? (music?.manual ? {
    ...music.manual, externalId: id, provider: 'manual', kind: 'track',
  } : undefined)

  return <>
    <Dialog title={previous ? 'Редактировать момент' : 'Новый момент'} onClose={onClose} busy={busy || preparing || picking}>
      <form className="form-stack moment-editor" onSubmit={async (event) => {
        event.preventDefault()
        if (!music || !valid || busy || preparing) return
        setBusy(true); setError('')
        try {
          await saveMoment({ id, content, music, image: photo, visibility, previous })
          writeDraft(draftKey)
          done()
        } catch (failure) { setError(failure instanceof Error ? failure.message : 'Момент не удалось сохранить.') }
        finally { setBusy(false) }
      }}>
        <div className="moment-header"><Artwork seed={author.profile.handle} url={author.avatar} />
          <div className="moment-author"><strong>{author.profile.name}</strong><span>@{author.profile.handle}</span></div>
        </div>
        <label className="field"><span>Запись <small>{content.length}/2000</small></span>
          <textarea maxLength={2000} rows={4} value={content} disabled={busy} placeholder="Что звучит в твоей жизни сейчас?"
            onChange={(event) => {
              const next = event.target.value
              setContent(next)
              writeDraft(draftKey, next)
            }} />
        </label>
        <ImageInput label="Фотография" url={image} present={hasImage} maxDimension={2048} acceptAvif={false} disabled={busy}
          onChange={setPhoto} onBusy={setPreparing} />
        <section className="moment-soundtrack" aria-label="Саундтрек">
          {track ? <TrackCard track={track} preview /> : <p><AudioLines size={21} /> Добавь саундтрек к этому моменту</p>}
          <div className="actions">
            <button type="button" className="button secondary" disabled={busy} onClick={() => setPicking(true)}>{track ? 'Заменить трек' : 'Выбрать трек'}</button>
            {track && <button type="button" className="text-button" disabled={busy} onClick={() => setMusic(undefined)}>Убрать трек</button>}
          </div>
        </section>
        <label className="field"><span>Кому виден момент</span><select value={visibility} disabled={busy}
          onChange={(event) => setVisibility(event.target.value === 'public' ? 'public' : 'private')}>
          <option value="private">Только для себя</option><option value="public">Публичная</option>
        </select></label>
        {visibility === 'public' && !author.isPublic && <p className="muted">Посетители увидят момент после открытия профиля.</p>}
        {error && <p className="error-text" role="alert">{error}</p>}
        {!valid && <p className="muted">{track ? 'Добавьте текст или фотографию.' : 'Каждому моменту нужен свой саундтрек.'}</p>}
        <div className="actions end">
          <button type="button" className="button secondary" aria-expanded={preview} disabled={busy}
            onClick={() => setPreview((value) => !value)}>{preview ? 'Скрыть предпросмотр' : 'Предпросмотр'}</button>
          <button className="button primary" disabled={!valid || busy || preparing}>
            {busy ? 'Сохраняем…' : previous ? 'Сохранить изменения' : 'Опубликовать'}
          </button>
        </div>
        {preview && <div className="moment-card moment-preview" aria-label="Предпросмотр публикации">
          {content.trim() && <p className="moment-content">{content.trim()}</p>}
          {image && <img className="moment-photo" src={image} alt="Предпросмотр фотографии" />}
          {track && <TrackCard track={track} preview />}
        </div>}
      </form>
    </Dialog>
    {picking && <MusicPicker account={author.account} collection={author.profile.music} onClose={() => setPicking(false)}
      onChoose={setMusic} />}
  </>
}

export function Wall({ handle, id, author, open, notify, viewer }: {
  handle?: string; id?: string; author?: Author; open: (hash: string) => void; notify: Notify; viewer?: boolean
}) {
  const [items, setItems] = useState<Moment[]>()
  const [media, setMedia] = useState<Record<string, MomentImages>>({})
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState(false)
  const [more, setMore] = useState(false)
  const [editing, setEditing] = useState<Moment | 'new'>()
  const [deleting, setDeleting] = useState<Moment>()
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const request = useRef(0)
  const lastSigned = useRef(new Map<string, number>())

  async function sign(batch: Moment[], token: number) {
    if (!batch.length) return
    const stamp = Date.now()
    batch.forEach((post) => lastSigned.current.set(post.id, stamp))
    const values = await momentImages(batch.map((item) => item.id)).catch(() => [])
    if (token === request.current) {
      setMedia((previous) => ({ ...previous, ...Object.fromEntries(values.map((value) => [value.id, value])) }))
    }
  }

  useEffect(() => {
    const token = ++request.current
    setFailure(''); setPending(false); setItems(undefined); setMedia({})
    const task = id ? loadMoment(id).then((post) => post ? [post] : []) : loadWall(handle)
    void task.then((rows) => {
      if (request.current !== token) return
      setItems(rows); setMore(!id && rows.length === wallPageSize)
      void sign(rows, token)
    }).catch((error: Error) => { if (request.current === token) setFailure(error.message) })
    return () => { request.current += 1 }
  }, [handle, id, refreshKey, viewer])

  async function next() {
    if (!items?.length || pending) return
    const token = request.current
    setPending(true); setFailure('')
    try {
      const rows = await loadWall(handle, items.at(-1))
      if (request.current !== token) return
      setItems([...items, ...rows]); setMore(rows.length === wallPageSize)
      void sign(rows, token)
    } catch (error) { if (request.current === token) setFailure(error instanceof Error ? error.message : 'Стена недоступна.') }
    finally { if (request.current === token) setPending(false) }
  }

  const reload = () => setRefreshKey((value) => value + 1)
  return <section className="moments-wall" aria-label={id ? 'Момент' : 'Стена'}>
    {!id && <div className="section-heading wall-heading"><h2>Стена</h2>
      {author && <button className="button primary" type="button" onClick={() => setEditing('new')}><Plus size={18} /> Новый момент</button>}
    </div>}
    {failure && <div role="alert" className="editor-card"><p>{failure}</p><button className="button secondary" type="button"
      onClick={items?.length ? () => { void next() } : reload}>Повторить</button></div>}
    {!items && !failure && <p className="muted" role="status">{id ? 'Загружаем момент…' : 'Загружаем стену…'}</p>}
    {items?.length === 0 && <Empty title={id ? 'Момент недоступен' : author ? 'У каждого момента есть свой саундтрек. Поделись первым' : 'Здесь пока тихо'} />}
    {items?.map((item) => <MomentCard key={item.id} moment={item} media={media[item.id]} open={open} notify={notify}
      onEdit={author ? () => setEditing(item) : undefined}
      onDelete={author ? () => { setDeleteError(''); setDeleting(item) } : undefined}
      refresh={() => {
        if (Date.now() - (lastSigned.current.get(item.id) ?? 0) > 100_000) void sign([item], request.current)
      }} />)}
    {more && <button type="button" className="button secondary wall-more" disabled={pending}
      onClick={() => { void next() }}>{pending ? 'Загружаем…' : 'Загрузить ещё'}</button>}
    {editing && author && <MomentEditor author={author} previous={editing === 'new' ? undefined : editing}
      previousPhoto={editing === 'new' ? undefined : media[editing.id]?.photo} onClose={() => setEditing(undefined)}
      done={() => { notify(editing === 'new' ? 'Момент опубликован.' : 'Момент обновлён.'); setEditing(undefined); reload() }} />}
    {deleting && <Dialog title="Удалить момент?" onClose={() => setDeleting(undefined)} busy={deleteBusy}>
      <p>Публикация исчезнет со стены, а её ссылка перестанет открываться.</p>
      {deleteError && <p className="error-text" role="alert">{deleteError}</p>}
      <div className="actions end">
        <button className="button secondary" disabled={deleteBusy} onClick={() => setDeleting(undefined)}>Отмена</button>
        <button className="button danger" disabled={deleteBusy} onClick={async () => {
          setDeleteBusy(true); setDeleteError('')
          try { await removeMoment(deleting); setDeleting(undefined); notify('Момент удалён.'); reload() }
          catch (error) { setDeleteError(error instanceof Error ? error.message : 'Момент не удалось удалить.') }
          finally { setDeleteBusy(false) }
        }}>Удалить</button>
      </div>
    </Dialog>}
  </section>
}
