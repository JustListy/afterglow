import { useEffect, useState, type FormEvent } from 'react'
import { Check, Eye, Link2, Palette, Plus, RotateCcw, Send, SlidersHorizontal, Trash2, UserRound } from 'lucide-react'
import { Dialog } from '../components/Dialog'
import { ImageInput, useBlobUrl } from '../components/ImageInput'
import { ThemePicker } from '../features/customization/ThemePicker'
import { blankProfile } from '../features/profile/defaults'
import { themeStyle } from '../themes/themes'
import { moodOptions, musicKinds, type ImageContext, type Profile } from '../types/profile'
import { httpsUrl, limits, validHandle, validCloudHandle } from '../utils/validation'
import { ProfilePage } from './ProfilePage'

const visibilityLabels = { track: 'Трек дня', album: 'Любимые альбомы', artist: 'Любимые исполнители' }
type EditorProps = {
  profile: Profile; images: ImageContext; telegramUser?: { name: string; handle: string }
  onSave: (next: Profile, uploads: ReadonlyMap<string, Blob>) => Promise<void>
  onReset?: () => Promise<void>
  checkHandle?: (value: string) => Promise<boolean>
  onDirty?: (dirty: boolean) => void
  onboarding?: boolean
  onPreview: (open: boolean) => void
  preview: boolean
}

export function EditorPage({ profile, images, telegramUser, onSave, onReset, onPreview, preview, checkHandle, onDirty, onboarding = false }: EditorProps) {
  const [draft, setDraft] = useState(profile)
  const [avatar, setAvatar] = useState<Blob | null>()
  const [cover, setCover] = useState<Blob | null>()
  const [background, setBackground] = useState<Blob | null>()
  const [firstTrack, setFirstTrack] = useState({ title: '', artist: '', url: '' })
  const [availability, setAvailability] = useState('')
  const [preparing, setPreparing] = useState(0)
  const [saving, setSaving] = useState(false)
  const [confirmation, setConfirmation] = useState<'blank' | 'demo'>()
  const [error, setError] = useState('')
  const avatarUrl = useBlobUrl(avatar ?? undefined)
  const coverUrl = useBlobUrl(cover ?? undefined)
  const backgroundUrl = useBlobUrl(background ?? undefined)
  const dirty = draft !== profile || avatar !== undefined || cover !== undefined || background !== undefined
    || Object.values(firstTrack).some(Boolean)
  const validateUsername = checkHandle ? validCloudHandle : validHandle
  useEffect(() => {
    onDirty?.(dirty)
    return () => onDirty?.(false)
  }, [onDirty, dirty])
  useEffect(() => {
    if (!onDirty || !dirty) return
    const warning = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warning)
    return () => window.removeEventListener('beforeunload', warning)
  }, [onDirty, dirty])

  function update<K extends keyof Profile>(key: K, value: Profile[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }
  function processing(busy: boolean) {
    setPreparing((count) => count + (busy ? 1 : -1))
  }
  function resetDraft(next: Profile) {
    setDraft(next)
    setAvatar(undefined)
    setCover(undefined)
    setBackground(undefined)
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || preparing) return
    const name = draft.name.trim()
    const handle = draft.handle.trim().toLowerCase()
    if (!name || !validateUsername(handle)) {
      setError(checkHandle ? 'Укажите имя и свободный никнейм из 3–24 латинских букв, цифр, дефисов или подчёркиваний.'
        : 'Укажите имя и никнейм из 3–24 латинских букв, цифр или символов подчёркивания.')
      return
    }
    if (draft.socials.some((entry) => !entry.label.trim() || !httpsUrl(entry.url))) {
      setError('Для каждой социальной ссылки укажите название и корректный HTTPS-адрес.')
      return
    }
    const addTrack = onboarding && Object.values(firstTrack).some(Boolean)
    const url = httpsUrl(firstTrack.url)
    if (addTrack && (!firstTrack.title.trim() || !firstTrack.artist.trim() || !url)) {
      setError('Укажите название, исполнителя и HTTPS-ссылку первого трека или оставьте все три поля пустыми.')
      return
    }
    const id = addTrack ? crypto.randomUUID() : undefined
    const uploads = new Map<string, Blob>()
    function uploadId(blob: Blob | null | undefined, current?: string) {
      if (blob === undefined) return current
      if (blob === null) return
      const id = crypto.randomUUID()
      uploads.set(id, blob)
      return id
    }
    setSaving(true)
    setError('')
    try {
      if (checkHandle && handle !== profile.handle && !await checkHandle(handle)) {
        setError('Этот никнейм недоступен.')
        return
      }
      if (checkHandle && !onboarding && handle !== profile.handle
          && !window.confirm('После смены никнейма старая ссылка на профиль может перестать работать. Продолжить?')) return
      await onSave({
        ...draft, name, handle, bio: draft.bio.trim(),
        music: id ? [...draft.music, { id, kind: 'track', title: firstTrack.title.trim(), artist: firstTrack.artist.trim(), url }] : draft.music,
        trackOfDay: id ?? draft.trackOfDay,
        socials: draft.socials.map((item) => ({ ...item, label: item.label.trim(), url: httpsUrl(item.url)! })),
        avatarId: uploadId(avatar, draft.avatarId), coverId: uploadId(cover, draft.coverId),
        backgroundId: uploadId(background, draft.backgroundId),
      }, uploads)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить профиль.')
    } finally {
      setSaving(false)
    }
  }

  const previewImages = new Map(images)
  if (avatarUrl) previewImages.set('draft-avatar', avatarUrl)
  if (coverUrl) previewImages.set('draft-cover', coverUrl)
  if (backgroundUrl) previewImages.set('draft-background', backgroundUrl)
  const busy = saving || preparing > 0

  return <>
    <div className="page-intro"><div><p className="eyebrow"><SlidersHorizontal size={15} /> Настройки</p><h1>{onboarding ? 'Создай своё пространство' : 'Редактор профиля'}</h1><p>{onboarding ? 'Создай пространство, которое звучит как ты.' : 'Настройте своё личное пространство.'}</p></div>
      <button className="button secondary" disabled={busy} onClick={() => onPreview(true)}><Eye size={17} /> Предпросмотр</button>
    </div>
    <form onSubmit={submit} className="editor-form">
      <section className="editor-card">
        <div className="profile-heading"><UserRound size={19} /><h2>О себе</h2></div>
        {telegramUser && <button type="button" className="button secondary" onClick={() => {
          setDraft((current) => ({
            ...current, name: telegramUser.name.slice(0, limits.name) || current.name,
            handle: validateUsername(telegramUser.handle) ? telegramUser.handle.toLowerCase() : current.handle,
          }))
        }}><Send size={16} /> Заполнить из Telegram</button>}
        <div className="form-grid">
          <label className="field"><span>Имя</span><input required maxLength={limits.name} value={draft.name} onChange={(event) => update('name', event.target.value)} /></label>
          <label className="field"><span>Никнейм</span><input required minLength={3} maxLength={limits.handle}
            pattern={checkHandle ? '[A-Za-z0-9_\\-]{3,24}' : '[A-Za-z0-9_]{3,24}'}
            autoCapitalize="none" spellCheck={false} value={draft.handle}
            onChange={(event) => { setAvailability(''); update('handle', event.target.value) }}
            onBlur={async (event) => {
              const value = event.currentTarget.value.toLowerCase()
              if (!checkHandle || !value || value === profile.handle) return
              if (!validCloudHandle(value)) { setAvailability('Этот никнейм недоступен.'); return }
              try {
                const available = await checkHandle(value)
                setAvailability(available ? 'Никнейм свободен.' : 'Никнейм недоступен.')
              } catch { setAvailability('Не удалось проверить никнейм.') }
            }} />
            <small>{checkHandle ? '3–24 символа: латиница, цифры, дефис и подчёркивание.' : '3–24 символа: латиница, цифры и подчёркивание.'}</small>
            {availability && <small role="status">{availability}</small>}
          </label>
        </div>
        <label className="field"><span>Описание</span><textarea rows={3} maxLength={limits.bio} value={draft.bio} onChange={(event) => update('bio', event.target.value)} /><small>{draft.bio.length} / {limits.bio}</small></label>
        <label className="field"><span>Настроение</span><select value={draft.mood} onChange={(event) => {
          const mood = moodOptions.find((entry) => entry === event.target.value)
          if (mood) update('mood', mood)
        }}>{moodOptions.map((mood) => <option key={mood}>{mood}</option>)}</select></label>
        <ImageInput label="Аватар" url={avatar === undefined && draft.avatarId ? images.get(draft.avatarId) : avatarUrl}
          present={avatar === undefined ? Boolean(draft.avatarId) : Boolean(avatar)} maxDimension={640} onChange={setAvatar} onBusy={processing} />
        <ImageInput label={checkHandle ? "Обложка профиля" : "Фоновое изображение"} url={cover === undefined && draft.coverId ? images.get(draft.coverId) : coverUrl}
          present={cover === undefined ? Boolean(draft.coverId) : Boolean(cover)} maxDimension={1800} onChange={setCover} onBusy={processing} />
      </section>
      <section className="editor-card">
        <div className="profile-heading"><Palette size={19} /><h2>Оформление</h2></div>
        <ThemePicker value={draft.theme} onChange={(value) => update('theme', value)} onReset={() => { update('theme', { name: 'Midnight' }); setCover(null); setBackground(null) }} />
        {checkHandle && <ImageInput label="Фоновое изображение" url={background === undefined && draft.backgroundId ? images.get(draft.backgroundId) : backgroundUrl}
          present={background === undefined ? Boolean(draft.backgroundId) : Boolean(background)} maxDimension={1800} onChange={setBackground} onBusy={processing} />}
      </section>
      <section className="editor-card">
        <div className="profile-heading"><Link2 size={19} /><h2>Ссылки и видимость</h2></div>
        {draft.socials.map((item, index) => <div className="social-field" key={item.id}>
          <label className="field"><span>Название ссылки {index + 1}</span><input required maxLength={limits.label} placeholder="Например, Bandcamp" value={item.label} onChange={(event) => update('socials', draft.socials.map((entry) => entry.id === item.id ? { ...entry, label: event.target.value } : entry))} /></label>
          <label className="field"><span>Адрес ссылки {index + 1}</span><input required type="url" maxLength={limits.url} placeholder="https://…" value={item.url} onChange={(event) => update('socials', draft.socials.map((entry) => entry.id === item.id ? { ...entry, url: event.target.value } : entry))} /></label>
          <button type="button" className="icon-button" aria-label={`Убрать ссылку ${index + 1}`} onClick={() => update('socials', draft.socials.filter((entry) => entry.id !== item.id))}><Trash2 size={17} /></button>
        </div>)}
        {draft.socials.length < limits.socials && <button type="button" className="button secondary" onClick={() => update('socials', [...draft.socials, { id: crypto.randomUUID(), label: '', url: '' }])}><Plus size={17} /> Добавить ссылку</button>}
        <fieldset className="check-list">
          <legend>Показывать в профиле</legend>
          {musicKinds.map((kind) => <label key={kind}><input type="checkbox" checked={draft.visibility[kind]} onChange={(event) => update('visibility', { ...draft.visibility, [kind]: event.target.checked })} /> {visibilityLabels[kind]}</label>)}
        </fieldset>
      </section>
      {onboarding && <section className="editor-card">
        <h2>Первый любимый трек</h2><p className="muted">Этот шаг можно пропустить.</p>
        {(['title', 'artist', 'url'] as const).map((field) => <label className="field" key={field}>
          <span>{{ title: 'Название трека', artist: 'Исполнитель', url: 'HTTPS-ссылка' }[field]}</span>
          <input type={field === 'url' ? 'url' : 'text'} maxLength={limits[field]} value={firstTrack[field]}
            onChange={(event) => setFirstTrack({ ...firstTrack, [field]: event.target.value })} />
        </label>)}
      </section>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="actions end"><button className="button primary" disabled={busy}><Check size={18} /> {saving ? 'Сохраняем…' : onboarding ? 'Создать профиль' : 'Сохранить профиль'}</button></div>
    </form>
    {onReset && <section className="editor-card editor-data">
      <div className="profile-heading"><RotateCcw size={18} /><h2>Локальные данные</h2></div>
      <div className="actions">
        <button className="button secondary" disabled={busy} onClick={() => setConfirmation('blank')}>Начать с пустого профиля</button>
        <button className="button secondary" disabled={busy} onClick={() => setConfirmation('demo')}>Сбросить к демоданным</button>
      </div>
    </section>}
    {preview && <Dialog title="Предпросмотр профиля" onClose={() => onPreview(false)}>
      <div className="preview-profile" style={themeStyle(draft.theme)}>
        <ProfilePage mode="preview" profile={{
          ...draft, avatarId: avatar === undefined ? draft.avatarId : avatar ? 'draft-avatar' : undefined,
          coverId: cover === undefined ? draft.coverId : cover ? 'draft-cover' : undefined,
          backgroundId: background === undefined ? draft.backgroundId : background ? 'draft-background' : undefined,
          socials: draft.socials.filter((item) => item.label.trim() && httpsUrl(item.url)).map((item) => ({ ...item, url: httpsUrl(item.url)! })),
        }} images={previewImages} />
      </div>
    </Dialog>}
    {confirmation && <Dialog title={confirmation === 'demo' ? 'Вернуть демонстрационный профиль?' : 'Начать с пустого профиля?'}
      onClose={() => setConfirmation(undefined)} busy={saving}>
      <p className="muted">{confirmation === 'demo'
        ? 'Профиль, коллекция, ссылки и загруженные изображения будут заменены демонстрационными данными.'
        : 'Будет открыт пустой черновик. Текущий профиль, коллекция и изображения будут заменены после сохранения.'}</p>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="actions end">
        <button className="button secondary" disabled={saving} onClick={() => setConfirmation(undefined)}>Отмена</button>
        <button className="button danger" disabled={saving} onClick={async () => {
          if (confirmation === 'blank') {
            resetDraft(blankProfile())
            setConfirmation(undefined)
            window.scrollTo({ top: 0 })
            return
          }
          setSaving(true)
          setError('')
          try { await onReset?.(); setConfirmation(undefined) }
          catch (failure) { setError(failure instanceof Error ? failure.message : 'Сброс не выполнен.') }
          finally { setSaving(false) }
        }}>{confirmation === 'demo' ? 'Сбросить данные' : 'Открыть черновик'}</button>
      </div>
    </Dialog>}
  </>
}
