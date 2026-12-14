import { useMemo, useState } from 'react'
import { Copy, Link2 } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import type { Profile } from '../../types/profile'
import { publicSnapshot, shareUrl } from './snapshot'

export function ShareDialog({ profile, onClose, onSuccess }: { profile: Profile; onClose: () => void; onSuccess: (message: string) => void }) {
  const [music, setMusic] = useState(true)
  const [socials, setSocials] = useState(true)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const snapshot = useMemo(() => publicSnapshot(profile, music, socials), [profile, music, socials])
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  function resetLink() {
    setUrl('')
    setError('')
    setCopied(false)
    setCopyError(false)
  }
  function createLink() {
    try {
      setUrl(shareUrl(window.location.href, snapshot))
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Ссылку не удалось сформировать.')
    }
  }

  return <Dialog title="Поделиться профилем" onClose={onClose}>
    <p className="muted">Получатель увидит снимок профиля на момент создания ссылки. Новые изменения потребуют новой ссылки.</p>
    <div className="share-summary">
      <strong>{snapshot.name} <span className="muted">@{snapshot.handle}</span></strong>
      {snapshot.bio && <p>{snapshot.bio}</p>}
      <p>{snapshot.mood} · {snapshot.theme.name}{snapshot.theme.accent || snapshot.theme.background ? ' · Свои цвета' : ''}</p>
    </div>
    <fieldset className="check-list">
      <legend>Добавить в снимок</legend>
      <label><input type="checkbox" checked={music} onChange={(event) => { setMusic(event.target.checked); resetLink() }} /> Видимые музыкальные блоки ({music ? snapshot.music.length : 0})</label>
      {music && snapshot.music.length > 0 && <ul className="share-details">{snapshot.music.map((item) => <li key={item.id}>{item.title}{item.artist ? ` — ${item.artist}` : ''}{item.url ? ` · ${item.url}` : ''}</li>)}</ul>}
      <label><input type="checkbox" checked={socials} onChange={(event) => { setSocials(event.target.checked); resetLink() }} /> Социальные ссылки ({socials ? snapshot.socials.length : 0})</label>
      {socials && snapshot.socials.length > 0 && <ul className="share-details">{snapshot.socials.map((item) => <li key={item.id}>{item.label} · {item.url}</li>)}</ul>}
    </fieldset>
    <p className="muted">Получателю показываются стандартные изображения. Используйте в описании и ссылках только сведения, которыми готовы поделиться.</p>
    {error && <p role="alert" className="error-text">{error}</p>}
    {url && <label className="field"><span><Link2 size={16} /> Публичная ссылка</span>
      <input readOnly value={url} onFocus={(event) => event.target.select()} onClick={(event) => event.currentTarget.select()} />
    </label>}
    {copyError && <p role="status" className="muted">Выделите ссылку и скопируйте её вручную.</p>}
    <div className="actions end">{!url ? (
      <button className="button primary" onClick={createLink}><Link2 size={16} /> Создать ссылку</button>
    ) : <button className="button primary" onClick={async () => {
      try {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setCopyError(false)
        onSuccess('Ссылка скопирована.')
      } catch {
        setCopyError(true)
      }
    }}><Copy size={16} /> {copied ? 'Скопировано' : 'Копировать'}</button>}</div>
  </Dialog>
}
