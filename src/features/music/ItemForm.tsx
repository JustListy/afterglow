import { useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { ImageInput, useBlobUrl } from '../../components/ImageInput'
import type { Kind, MusicItem } from '../../types/profile'
import { httpsUrl, limits } from '../../utils/validation'

export const labels = {
  track: { plural: 'Треки', title: 'Название трека', add: 'Добавить трек', empty: 'Треков пока нет' },
  album: { plural: 'Альбомы', title: 'Название альбома', add: 'Добавить альбом', empty: 'Альбомов пока нет' },
  artist: { plural: 'Исполнители', title: 'Имя исполнителя', add: 'Добавить исполнителя', empty: 'Исполнителей пока нет' },
}

export function ItemForm({ kind, item, imageUrl, onClose, onSave }: {
  kind: Kind; item?: MusicItem; imageUrl?: string; onClose: () => void;
  onSave: (item: MusicItem, image: Blob | undefined, makeTrackOfDay: boolean) => Promise<void>
}) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [artist, setArtist] = useState(item?.artist ?? '')
  const [link, setLink] = useState(item?.url ?? '')
  const [image, setImage] = useState<Blob | null>()
  const [featured, setFeatured] = useState(false)
  const [error, setError] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [saving, setSaving] = useState(false)
  const draftImageUrl = useBlobUrl(image ?? undefined)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || preparing) return
    const url = httpsUrl(link)
    if (!title.trim() || (kind === 'track' && !artist.trim())) {
      setError('Заполните название и обязательные поля.')
      return
    }
    if ((kind === 'track' || link.trim()) && !url) {
      setError('Укажите корректную HTTPS-ссылку.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave({
        id: item?.id ?? crypto.randomUUID(), kind, title: title.trim(),
        artist: artist.trim() || undefined, url,
        imageId: image ? crypto.randomUUID() : image === undefined ? item?.imageId : undefined,
      }, image ?? undefined, featured)
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить изменения.')
    } finally {
      setSaving(false)
    }
  }

  return <Dialog title={item ? 'Редактировать запись' : labels[kind].add} onClose={onClose} busy={preparing || saving}>
    <form className="form-stack" onSubmit={submit}>
      <label className="field"><span>{labels[kind].title}</span><input required maxLength={limits.title} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      {kind !== 'artist' && <label className="field"><span>Исполнитель</span><input required={kind === 'track'} maxLength={limits.artist} value={artist} onChange={(event) => setArtist(event.target.value)} /></label>}
      <label className="field"><span>Ссылка на музыкальный сервис</span><input type="url" required={kind === 'track'} maxLength={limits.url} placeholder="https://…" value={link} onChange={(event) => setLink(event.target.value)} /></label>
      <ImageInput label={kind === 'artist' ? 'Фото исполнителя' : 'Изображение обложки'}
        url={image === undefined ? imageUrl : draftImageUrl} present={image === undefined ? Boolean(item?.imageId) : Boolean(image)}
        onChange={setImage} onBusy={setPreparing} />
      {kind === 'track' && <label className="check-inline"><input type="checkbox" checked={featured} onChange={(event) => setFeatured(event.target.checked)} /> Выбрать как трек дня</label>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="actions end">
        <button type="button" className="button secondary" disabled={preparing || saving} onClick={onClose}>Отмена</button>
        <button className="button primary" disabled={preparing || saving}><Check size={17} /> {saving ? 'Сохраняем…' : 'Сохранить'}</button>
      </div>
    </form>
  </Dialog>
}
