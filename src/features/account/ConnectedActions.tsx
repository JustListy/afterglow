import { useState } from 'react'
import { ArrowUpRight, Copy, Download, Globe2, LogOut, ShieldCheck, Trash2 } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { removeAccount, telegramLink, webProfileLink, type CloudProfile } from '../../services/cloud'
import type { Profile } from '../../types/profile'

export function ShareProfile({ handle, onClose }: { handle: string; onClose: () => void }) {
  const [notice, setNotice] = useState('')
  const web = webProfileLink(handle)
  const telegram = telegramLink(handle)

  async function copy(link: string) {
    try { await navigator.clipboard.writeText(link); setNotice('Ссылка скопирована.') }
    catch { setNotice('Выделите адрес и скопируйте его вручную.') }
  }

  return <Dialog title="Поделиться профилем" onClose={onClose}>
    <label className="field"><span>Веб-ссылка</span><input readOnly value={web} onFocus={(event) => event.target.select()} /></label>
    <button type="button" className="button secondary" onClick={() => void copy(web)}><Copy size={16} /> Копировать веб-ссылку</button>
    <label className="field"><span>Ссылка для Telegram</span><input readOnly value={telegram} onFocus={(event) => event.target.select()} /></label>
    <div className="actions">
      <button type="button" className="button secondary" onClick={() => void copy(telegram)}><Copy size={16} /> Копировать ссылку для Telegram</button>
      <a className="button secondary" href={telegram} target="_blank" rel="noreferrer">Открыть в Telegram <ArrowUpRight size={16} /></a>
    </div>
    {notice && <p className="muted" role="status">{notice}</p>}
  </Dialog>
}

export function DeleteDialog({ retry = false, onClose, onDeleted }: {
  retry?: boolean; onClose: () => void; onDeleted: () => void
}) {
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  return <Dialog title={retry ? 'Завершить удаление аккаунта' : 'Удалить аккаунт?'} onClose={onClose} busy={busy}>
    <p>Профиль, коллекция и изображения будут удалены из облака. Чтобы подтвердить, введите «УДАЛИТЬ».</p>
    <form className="form-stack" onSubmit={async (event) => {
      event.preventDefault()
      if (busy || confirmation !== 'УДАЛИТЬ') return
      setError('')
      setBusy(true)
      try { await removeAccount(confirmation); onDeleted() }
      catch (failure) {
        setError(failure instanceof Error ? `${failure.message} Если удаление началось, повторите попытку.` : 'Повторите попытку удаления.')
      } finally { setBusy(false) }
    }}>
      <label className="field"><span>Подтверждение</span><input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required /></label>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="actions end"><button className="button danger" disabled={busy || confirmation !== 'УДАЛИТЬ'}>
        <Trash2 size={16} /> {busy ? 'Удаляем…' : 'Удалить аккаунт'}</button></div>
    </form>
  </Dialog>
}

export function AccountPage({ record, onPrivacy, onShare, onRename, onSignOut, onImport, onDeleted }: {
  record: CloudProfile; onPrivacy: (value: boolean) => Promise<void>; onShare: () => void; onRename: () => void;
  onSignOut: () => Promise<void>; onImport?: () => void; onDeleted: () => void
}) {
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function perform(action: () => Promise<void>) {
    setError('')
    setBusy(true)
    try { await action() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Операцию не удалось завершить.') }
    finally { setBusy(false) }
  }
  function exportData() {
    const data = { version: 2, createdAt: record.createdAt, isPublic: record.isPublic, profile: record.profile }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `afterglow-${record.profile.handle}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <>
    <div className="page-intro"><div><p className="eyebrow"><ShieldCheck size={15} /> Аккаунт</p><h1>Настройки</h1></div></div>
    <div className="editor-form">
      <section className="editor-card">
        <h2>{record.profile.name} · @{record.profile.handle}</h2>
        <p className="muted">Подключён вход через Telegram.</p>
        <button className="button secondary" onClick={onRename}>Изменить никнейм</button>
      </section>
      <section className="editor-card">
        <div className="profile-heading"><Globe2 size={19} /><h2>Приватность</h2></div>
        <label className="check-inline"><input type="checkbox" checked={record.isPublic} disabled={busy}
          onChange={(event) => { const value = event.target.checked; void perform(() => onPrivacy(value)) }} /> Публичный профиль</label>
        <p className="muted">{record.isPublic ? 'Профиль доступен по ссылке и в поиске.' : 'Профиль виден только вам.'}</p>
        {record.isPublic && <button className="button secondary" onClick={onShare}><Copy size={16} /> Получить ссылку</button>}
      </section>
      <section className="editor-card">
        <h2>Ваши данные</h2>
        <div className="actions">
          <button className="button secondary" onClick={exportData}><Download size={16} /> Экспорт JSON</button>
          {onImport && <button className="button secondary" onClick={onImport}>Перенести локальный профиль</button>}
          <button className="button secondary" disabled={busy} onClick={() => void perform(onSignOut)}><LogOut size={16} /> Выйти</button>
          <button className="button secondary" disabled={busy} onClick={() => setDeleting(true)}><Trash2 size={16} /> Удалить аккаунт</button>
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
      </section>
    </div>
    {deleting && <DeleteDialog onClose={() => setDeleting(false)} onDeleted={onDeleted} />}
  </>
}

export function ImportProfile({ profile, replace, onClose, onImport }: {
  profile: Profile; replace: boolean; onClose: () => void; onImport: (handle: string) => Promise<void>
}) {
  const [handle, setHandle] = useState(profile.handle)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Dialog title="Мы нашли твоё прежнее пространство" onClose={onClose} busy={busy}>
    <p>Хочешь сохранить его в новом аккаунте Afterglow?</p>
    <ul className="import-summary">
      <li>{profile.name}{profile.bio && ` — ${profile.bio}`}</li>
      <li>Тема {profile.theme.name}, настроение «{profile.mood}»</li>
      <li>{profile.music.length} музыкальных записей и {profile.socials.length} ссылок</li>
      <li>Изображения, доступные в этом браузере</li>
    </ul>
    <form className="form-stack" onSubmit={async (event) => {
      event.preventDefault()
      setError('')
      setBusy(true)
      try { await onImport(handle.trim().toLowerCase()) }
      catch (failure) { setError(failure instanceof Error ? failure.message : 'Не удалось перенести данные.') }
      finally { setBusy(false) }
    }}>
      <label className="field"><span>Никнейм в облаке</span><input value={handle} required minLength={3} maxLength={24}
        onChange={(event) => setHandle(event.target.value)} /></label>
      {replace && <label className="check-inline"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        Я хочу заменить текущий облачный профиль и его коллекцию.</label>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="actions end">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Позже</button>
        <button className="button primary" disabled={busy || (replace && !confirmed)}>{busy ? 'Переносим…' : 'Перенести данные'}</button>
      </div>
    </form>
  </Dialog>
}
