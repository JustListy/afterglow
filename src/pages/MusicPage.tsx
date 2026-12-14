import { useState } from 'react'
import { ArrowUpRight, Disc3, Headphones, Music2, Pencil, Plus, Star, Trash2, UserRound } from 'lucide-react'
import { Artwork } from '../components/Artwork'
import { Dialog } from '../components/Dialog'
import { Empty } from '../components/Empty'
import { ItemForm, labels } from '../features/music/ItemForm'
import { musicKinds, type ImageContext, type Kind, type MusicItem, type Profile } from '../types/profile'
import { limits } from '../utils/validation'

const icons = { track: Music2, album: Disc3, artist: UserRound }
type Props = {
  profile: Profile; images: ImageContext; onSave: (profile: Profile, images?: ReadonlyMap<string, Blob>) => Promise<void>
  notify: (message: string, error?: boolean) => void
}

export function MusicPage({ profile, images, onSave, notify }: Props) {
  const [kind, setKind] = useState<Kind>('track')
  const [editing, setEditing] = useState<{ kind: Kind; item?: MusicItem }>()
  const [deleting, setDeleting] = useState<MusicItem>()
  const [deleteError, setDeleteError] = useState('')
  const [busy, setBusy] = useState(false)
  const items = profile.music.filter((item) => item.kind === kind)
  const limitReached = profile.music.length >= limits.music

  async function work(next: Profile, message: string) {
    setBusy(true)
    try {
      await onSave(next)
      setDeleting(undefined)
      notify(message)
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Не удалось сохранить изменения.'
      if (deleting) setDeleteError(detail)
      else notify(detail, true)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="page-intro"><div><p className="eyebrow"><Headphones size={15} /> Моя коллекция</p><h1>Музыка</h1><p>Соберите то, что хочется переслушивать.</p></div>
      <button className="button primary" disabled={limitReached || busy} onClick={() => setEditing({ kind })}><Plus size={18} /> {labels[kind].add}</button>
    </div>
    <nav aria-label="Категории коллекции" className="segments">
      {musicKinds.map((value) => {
        const Icon = icons[value]
        return <button key={value} type="button" aria-pressed={value === kind} onClick={() => setKind(value)}><Icon size={17} /> {labels[value].plural}</button>
      })}
    </nav>
    {limitReached && <p className="muted" role="status">В коллекции может быть не более {limits.music} записей.</p>}
    {items.length ? <ul className="collection-list">
      {items.map((item) => <li className="collection-row" key={item.id}>
        <Artwork seed={item.id} url={item.imageId ? images.get(item.imageId) : undefined} />
        <div className="collection-title"><h2>{item.title}</h2>{item.artist && <p>{item.artist}</p>}
          {profile.trackOfDay === item.id && <small><Star size={12} /> Трек дня</small>}
        </div>
        <div className="collection-tools">
          {item.url && <a className="icon-button" aria-label={`Открыть ссылку: ${item.title}`} title="Открыть ссылку" href={item.url} target="_blank" rel="noreferrer"><ArrowUpRight size={18} /></a>}
          {item.kind === 'track' && <button className="icon-button" disabled={busy} type="button" title="Трек дня"
            aria-label={`Трек дня: ${item.title}`} aria-pressed={profile.trackOfDay === item.id}
            onClick={() => { void work({ ...profile, trackOfDay: profile.trackOfDay === item.id ? undefined : item.id }, profile.trackOfDay === item.id ? 'Выбор трека дня снят.' : 'Трек дня обновлён.') }}><Star size={18} /></button>}
          <button className="icon-button" type="button" disabled={busy} aria-label={`Редактировать: ${item.title}`} onClick={() => setEditing({ kind, item })}><Pencil size={17} /></button>
          <button className="icon-button" type="button" disabled={busy} aria-label={`Удалить: ${item.title}`} onClick={() => { setDeleteError(''); setDeleting(item) }}><Trash2 size={17} /></button>
        </div>
      </li>)}
    </ul> : <Empty title={labels[kind].empty}><button className="text-button" disabled={limitReached} onClick={() => setEditing({ kind })}><Plus size={17} /> {labels[kind].add}</button></Empty>}

    {editing && <ItemForm kind={editing.kind} item={editing.item}
      imageUrl={editing.item?.imageId ? images.get(editing.item.imageId) : undefined}
      onClose={() => setEditing(undefined)}
      onSave={async (item, image, featured) => {
        const music = editing.item ? profile.music.map((entry) => entry.id === item.id ? item : entry) : [...profile.music, item]
        const added = image && item.imageId ? new Map([[item.imageId, image]]) : undefined
        await onSave({ ...profile, music, trackOfDay: featured ? item.id : profile.trackOfDay }, added)
        notify(editing.item ? 'Запись обновлена.' : 'Запись добавлена.')
      }} />}
    {deleting && <Dialog title="Удалить запись?" onClose={() => setDeleting(undefined)} busy={busy}>
      <p className="muted">«{deleting.title}» будет удалена из вашей коллекции.</p>
      {deleteError && <p className="error-text" role="alert">{deleteError}</p>}
      <div className="actions end">
        <button className="button secondary" disabled={busy} onClick={() => setDeleting(undefined)}>Отмена</button>
        <button className="button danger" disabled={busy} onClick={() => {
          void work({
            ...profile, music: profile.music.filter((item) => item.id !== deleting.id),
            trackOfDay: profile.trackOfDay === deleting.id ? undefined : profile.trackOfDay,
          }, 'Запись удалена.')
        }}><Trash2 size={16} /> Удалить</button>
      </div>
    </Dialog>}
  </>
}
