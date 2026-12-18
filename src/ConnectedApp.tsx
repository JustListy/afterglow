import { GlassActive } from './components/GlassActive'
import { GlassLoading } from './components/GlassLoading'
import { Wall } from './features/moments/Wall'
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { AudioLines, Search, Settings, SlidersHorizontal, Sparkle, UserRound } from 'lucide-react'
import { MotionConfig, motion, useReducedMotion } from 'motion/react'
import { AccountPage, DeleteDialog, ImportProfile, ShareProfile } from './features/account/ConnectedActions'
import { blankProfile } from './features/profile/defaults'
import { decodeSnapshot } from './features/profile/snapshot'
import { imageIds } from './hooks/useImages'
import { paths, useRoute, type Page } from './hooks/useRoute'
import { DiscoverPage } from './pages/DiscoverPage'
import { EditorPage } from './pages/EditorPage'
import { MusicPage } from './pages/MusicPage'
import { ProfilePage } from './pages/ProfilePage'
import {
  authenticateTelegram, cloud, loadMine, loadPublic, onSessionChange, profileFromLaunch, saveCloud, signedImages,
  signOut, telegramLink, usernameAvailable, type CloudProfile,
} from './services/cloud'
import { readImages } from './services/images'
import { profileRepository, storageKey } from './services/profileRepository'
import { feedback, loadTelegram, syncTelegramInsets, telegram, telegramColors, telegramUser } from './services/telegram'
import { themes, themeStyle } from './themes/themes'
import type { ImageContext, Profile } from './types/profile'

type Connection = 'loading' | 'guest' | 'ready' | 'deleting' | 'signed-out' | 'error'
type PublicState = { status: 'loading' | 'missing' | 'private' | 'error' } | { status: 'ok'; profile: Profile }
const blank = blankProfile()
const noImages: ImageContext = new Map()
const navigation = [
  { page: 'home', caption: 'Профиль', icon: UserRound },
  { page: 'music', caption: 'Музыка', icon: AudioLines },
  { page: 'editor', caption: 'Редактор', icon: SlidersHorizontal },
  { page: 'discover', caption: 'Поиск', icon: Search },
  { page: 'account', caption: 'Настройки', icon: Settings },
] as const

function oldLocalProfile() {
  try {
    if (!localStorage.getItem(storageKey)) return
    const result = profileRepository.load()
    if (!result.warning) return result.profile
  } catch { /* The connected profile can still be used. */ }
}

function Waiting({ children }: { children: string }) {
  return <GlassLoading message={children} />
}

export function ConnectedApp() {
  const dirty = useRef(false)
  const allowLeave = () => !dirty.current || window.confirm('В редакторе есть несохранённые изменения. Выйти?')
  const route = useRoute(allowLeave)
  const currentRoute = useRef(route)
  currentRoute.current = route
  const reducedMotion = useReducedMotion()
  const [connected, setConnected] = useState<Connection>('loading')
  const [signedAccount, setSignedAccount] = useState<string>()
  const [record, setRecord] = useState<CloudProfile>()
  const [publicResult, setPublicState] = useState<{ handle: string; result: PublicState }>()
  const [online, setOnline] = useState(navigator.onLine)
  const [telegramReady, setTelegramReady] = useState(false)
  const [sharing, setSharing] = useState<string>()
  const [preview, setPreview] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [deletionOpen, setDeletionOpen] = useState(false)
  const [legacy] = useState(oldLocalProfile)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [mediaRetry, setMediaRetry] = useState(0)
  const [images, setImages] = useState<ImageContext>(noImages)
  const readyOnce = useRef(false)
  const launchOpened = useRef(false)
  const lastMediaAttempt = useRef(0)
  const pending = useRef(false)
  const currentRecord = useRef(record)
  currentRecord.current = record
  const { hash, page, publicMode } = route
  const snapshot = publicMode && hash.includes('~') ? decodeSnapshot(hash) : undefined
  const publicRoute = !hash.includes('~') ? /^#\/profile\/([a-z0-9_-]{3,24})(?:\/(wall|music))?$/i.exec(hash) : null
  const handle = publicRoute?.[1]?.toLowerCase()
  const postRoute = /^#\/post(?:\/|$)/.test(hash)
  const postId = postRoute ? hash.slice('#/post/'.length).toLowerCase() : undefined
  const section = publicRoute?.[2] ?? (hash === '#/wall' ? 'wall' : page === 'music' ? 'music' : 'overview')
  const profileSection = section === 'wall' || section === 'music' ? section : 'overview'
  const publicState = handle && publicResult?.handle === handle ? publicResult.result : undefined
  const profile = record?.profile
  const publicProfile = publicState?.status === 'ok' ? publicState.profile : undefined
  const visibleProfile = publicMode ? snapshot ?? publicProfile : profile
  const mediaKey = visibleProfile && !snapshot ? imageIds(visibleProfile).sort().join('|') : ''
  const settings = visibleProfile?.theme ?? blank.theme
  const color = settings.background ?? themes[settings.name].background
  const dirtyUpdate = useCallback((next: boolean) => { dirty.current = next }, [])

  useEffect(() => {
    let active = true
    let unsubscribe: (() => void) | undefined
    void loadTelegram().then((api) => {
      if (!active) return
      if (!api) { setConnected('guest'); return }
      api.ready()
      api.expand()
      syncTelegramInsets(api)
      const update = () => syncTelegramInsets(api)
      const events = ['safeAreaChanged', 'contentSafeAreaChanged', 'viewportChanged']
      events.forEach((event) => api.onEvent?.(event, update))
      unsubscribe = () => events.forEach((event) => api.offEvent?.(event, update))
      setTelegramReady(true)
      if (!launchOpened.current) {
        launchOpened.current = true
        const launchRoute = profileFromLaunch(api.initDataUnsafe?.start_param)
        if (launchRoute && !currentRoute.current.publicMode) currentRoute.current.open(launchRoute, true)
      }
    })
    return () => { active = false; unsubscribe?.(); delete document.documentElement.dataset.telegram }
  }, [])
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update); window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    let restingHeight = viewport.height
    const sync = () => {
      const editing = document.activeElement?.matches('textarea, input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color])')
      if (!editing) restingHeight = viewport.height
      document.documentElement.toggleAttribute('data-afterglow-keyboard', Boolean(editing && restingHeight - viewport.height > 120))
    }
    viewport.addEventListener('resize', sync)
    document.addEventListener('focusin', sync)
    return () => {
      viewport.removeEventListener('resize', sync)
      document.removeEventListener('focusin', sync)
      document.documentElement.removeAttribute('data-afterglow-keyboard')
    }
  }, [])
  useEffect(() => {
    if (!telegramReady) return
    let active = true
    setConnected('loading')
    async function connect() {
      try {
        const session = await authenticateTelegram(telegram()?.initData ?? '')
        const previous = await loadMine()
        if (!active) return
        readyOnce.current = true
        if (previous === 'deleting') { setConnected('deleting'); return }
        setSignedAccount(session.user.id)
        setRecord(previous)
        setConnected('ready')
        if (legacy && !previous) setImportOpen(true)
      } catch (failure) {
        if (!active) return
        setConnected('error')
        setError(failure instanceof Error ? failure.message : 'Вход через Telegram не выполнен.')
      }
    }
    void connect()
    return () => { active = false }
  }, [legacy, retry, telegramReady])
  useEffect(() => {
    const subscription = onSessionChange((session) => {
      if (!session && readyOnce.current) {
        readyOnce.current = false
        setConnected('signed-out'); setSignedAccount(undefined); setRecord(undefined); setImages(noImages)
      }
    })
    return () => subscription?.unsubscribe()
  }, [])
  useEffect(() => {
    if (!handle) { setPublicState(undefined); return }
    let active = true
    setPublicState({ handle, result: { status: 'loading' } })
    void loadPublic(handle).then((result) => {
      if (active) setPublicState({ handle, result })
    }).catch(() => { if (active) setPublicState({ handle, result: { status: 'error' } }) })
    return () => { active = false }
  }, [handle, online, retry])
  useEffect(() => {
    setImages(noImages)
    if (!mediaKey) return
    let active = true
    lastMediaAttempt.current = Date.now()
    void signedImages(handle ? { action: 'public', handle } : { action: 'mine' })
      .then((values) => { if (active) setImages(values) })
      .catch(() => { if (active) setNotice('Изображения временно недоступны.') })
    return () => { active = false }
  }, [handle, mediaKey, mediaRetry])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4300)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    window.scrollTo(0, 0)
    if (telegramReady) telegramColors(color)
  }, [hash, color, telegramReady])

  const backAction = useRef(() => {})
  backAction.current = () => {
    const dialog = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
    if (dialog) dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    else if (window.history.state?.afterglowBack || allowLeave()) route.back()
  }
  useEffect(() => {
    const back = telegramReady ? telegram()?.BackButton : undefined
    if (!back) return
    const visible = publicMode || section === 'wall' || page !== 'home' || Boolean(sharing || preview || importOpen || deletionOpen)
    if (!visible) { back.hide(); return }
    const action = () => backAction.current()
    back.onClick(action); back.show()
    return () => { back.offClick(action); back.hide() }
  }, [telegramReady, page, section, publicMode, sharing, preview, importOpen, deletionOpen])

  function refreshImage(event: MouseEvent | React.SyntheticEvent) {
    if (!(event.target instanceof HTMLImageElement) || !mediaKey || Date.now() - lastMediaAttempt.current < 85000) return
    lastMediaAttempt.current = Date.now()
    setMediaRetry((value) => value + 1)
  }
  function go(next: Page) {
    if (!allowLeave()) return
    setPreview(false); setSharing(undefined); feedback()
    route.navigate(next)
  }
  function follow(event: MouseEvent<HTMLAnchorElement>, next: Page) {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    go(next)
  }
  async function save(next: Profile, uploads?: ReadonlyMap<string, Blob>, privacy?: boolean, importLocal = false) {
    if (pending.current) throw new Error('Дождитесь окончания текущего сохранения.')
    pending.current = true
    try {
      const prior = currentRecord.current
      const updated = await saveCloud(next, prior, privacy ?? prior?.isPublic ?? false, uploads, importLocal)
      currentRecord.current = updated
      setRecord(updated)
    } finally { pending.current = false }
  }
  async function importProfile(username: string) {
    if (!legacy || !await usernameAvailable(username)) throw new Error('Выберите свободный никнейм Afterglow.')
    const ids = imageIds(legacy)
    const blobs = ids.length ? await readImages(ids).catch(() => new Map<string, Blob>()) : new Map<string, Blob>()
    await save({ ...legacy, handle: username }, blobs, false, true)
    dirty.current = false
    setImportOpen(false)
    route.navigate('home')
    setNotice(blobs.size === ids.length ? 'Локальный профиль перенесён.' : 'Профиль перенесён. Часть локальных изображений недоступна.')
  }
  function signedOut() {
    readyOnce.current = false
    setRecord(undefined); setSignedAccount(undefined); setConnected('signed-out'); setDeletionOpen(false); setNotice('')
    route.navigate('home')
  }
  function shareOwn() {
    if (!record?.isPublic) { setNotice('Включите публичный профиль в настройках.'); route.navigate('account'); return }
    setSharing(record.profile.handle)
  }

  const owner = connected === 'ready' && Boolean(record)
  const navigationItems = owner ? navigation : navigation.filter((entry) => entry.page === 'discover')
  const author = owner && record && signedAccount ? {
    profile: record.profile, avatar: record.profile.avatarId ? images.get(record.profile.avatarId) : undefined,
    isPublic: record.isPublic, account: signedAccount,
  } : undefined
  const tabs = (visitor?: string) => <nav className="segments profile-tabs" aria-label="Разделы профиля">
    {([['overview', 'Обзор'], ['wall', 'Стена'], ['music', 'Музыка']] as const).map(([id, label]) => {
      const path = visitor ? `#/profile/${visitor}${id === 'overview' ? '' : `/${id}`}`
        : id === 'overview' ? '#/' : `#/${id}`
      return <a key={id} href={path} aria-current={profileSection === id ? 'page' : undefined} onClick={(event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
        event.preventDefault()
        if (allowLeave()) { if (profileSection !== id) feedback(); route.open(path) }
      }}>{profileSection === id && <GlassActive group="profile" />}{label}</a>
    })}
  </nav>
  const sharedMissing = snapshot ? false : !handle || publicState?.status === 'missing'

  return <MotionConfig reducedMotion="user"><div className="app connected-app" style={themeStyle(settings)} onErrorCapture={refreshImage}>
    <header className="site-header"><div className="site-header-inner">
      <a className="brand" href={paths.home} onClick={(event) => follow(event, 'home')}><Sparkle size={25} fill="currentColor" /><span>afterglow<span>.</span></span></a>
      <nav className={owner ? 'navigation connected-nav' : 'guest-nav'} aria-label="Основная навигация">
        {navigationItems.map(({ page: item, caption, icon: Icon }) => <a key={item} href={paths[item]}
          className={owner ? undefined : 'button secondary'} aria-current={!publicMode && page === item ? 'page' : undefined}
          onClick={(event) => follow(event, item)}>{owner && !publicMode && page === item && <GlassActive group="main" />}<Icon size={17} /><span>{caption}</span></a>)}
      </nav>
    </div></header>
    <main className="site-main">
      {!online && <p className="public-banner" role="status">Нет подключения. Подключитесь к интернету, чтобы загрузить или сохранить данные.</p>}
      <motion.div key={hash || page} initial={reducedMotion ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
        transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 38, mass: .65 }}>
        {postRoute ? <Wall id={postId || 'invalid'} author={author} open={route.open} notify={setNotice} viewer={owner} />
          : publicMode ? <>
          {snapshot && <ProfilePage profile={snapshot} images={noImages} mode="public" />}
          {!snapshot && handle && (!publicState || publicState.status === 'loading') && <Waiting>Загружаем профиль…</Waiting>}
          {!snapshot && publicProfile && <>
            <div className="actions connected-share"><button className="button secondary" onClick={() => setSharing(publicProfile.handle)}>Поделиться профилем</button></div>
            <ProfilePage profile={publicProfile} images={images} mode="connected" tabs={tabs(handle)}
              section={profileSection} wall={<Wall handle={handle} open={route.open} notify={setNotice} viewer={owner} />} />
          </>}
          {sharedMissing && <section className="editor-card"><h1>Профиль не найден</h1><p>Проверьте адрес или найдите профиль в поиске.</p></section>}
          {publicState?.status === 'private' && <section className="editor-card"><h1>Профиль закрыт</h1><p>Владелец ограничил доступ к странице.</p></section>}
          {publicState?.status === 'error' && <section className="editor-card"><h1>Профиль не загрузился</h1><p>Проверьте подключение и повторите попытку.</p>
            <button className="button secondary" onClick={() => setRetry((value) => value + 1)}>Повторить загрузку</button></section>}
        </> : page === 'discover' ? <DiscoverPage onProfile={(name) => route.open(`#/profile/${name}`)} /> : <>
          {connected === 'loading' && <Waiting>Загружаем Afterglow…</Waiting>}
          {connected === 'guest' && <section className="welcome-card">
            <span className="eyebrow"><Sparkle size={15} /> Afterglow</span><h1>Your own corner<br /> of the internet.</h1>
            <p>Создай пространство, которое звучит как ты.</p>
            <div className="actions"><a className="button primary" href={telegramLink()}>Создать своё пространство в Telegram</a>
              <button className="button secondary" onClick={() => go('discover')}>Найти пространство</button></div>
          </section>}
          {(connected === 'error' || connected === 'signed-out') && <section className="editor-card">
            <h1>{connected === 'signed-out' ? 'Вы вышли из аккаунта' : 'Вход через Telegram не выполнен'}</h1>
            <p>{connected === 'signed-out' ? 'Откройте Afterglow заново из профиля бота.' : error}</p>
            {connected === 'error' && <button className="button secondary" onClick={() => setRetry((value) => value + 1)}>Повторить попытку</button>}
            <a className="button primary" href={telegramLink()}>Открыть в Telegram</a>
          </section>}
          {connected === 'deleting' && <section className="editor-card"><h1>Удаление аккаунта</h1>
            <button className="button danger" onClick={() => setDeletionOpen(true)}>Завершить удаление</button></section>}
          {connected === 'ready' && !record && <>
            {legacy && <div className="public-banner"><button className="text-button" onClick={() => setImportOpen(true)}>Перенести прежнее пространство</button></div>}
            <EditorPage onboarding profile={blank} images={noImages} telegramUser={telegramUser()} checkHandle={usernameAvailable}
              onDirty={dirtyUpdate} preview={preview} onPreview={setPreview} onSave={async (next, uploads) => {
                await save(next, uploads); dirty.current = false; setNotice('Профиль создан.'); route.navigate('home')
              }} />
          </>}
          {record && owner && <>
            {page === 'home' && <ProfilePage profile={record.profile} images={images} onEdit={() => go('editor')} onShare={shareOwn}
              onMusic={() => go('music')} onFeatured={() => route.open('#/music?featured')} tabs={tabs()} section={profileSection}
              wall={<Wall author={author} open={route.open} notify={setNotice} viewer={owner} />} />}
            {page === 'music' && <>{tabs()}<MusicPage profile={record.profile} images={images} reorder onSave={save} notify={setNotice}
              account={signedAccount} startFeatured={hash.endsWith('?featured')} /></>}
            {page === 'editor' && <EditorPage key={record.revision} profile={record.profile} images={images} checkHandle={usernameAvailable}
              onDirty={dirtyUpdate} preview={preview} onPreview={setPreview} onSave={async (next, uploads) => {
                await save(next, uploads); dirty.current = false; setNotice('Профиль сохранён.'); route.navigate('home')
              }} />}
            {page === 'account' && <AccountPage record={record} onShare={shareOwn} onRename={() => go('editor')}
              onImport={legacy && !record.imported ? () => setImportOpen(true) : undefined}
              onPrivacy={async (value) => { await save(record.profile, undefined, value); setNotice(value ? 'Профиль опубликован.' : 'Профиль закрыт.') }}
              onSignOut={async () => { await signOut(); signedOut() }} onDeleted={signedOut} />}
          </>}
        </>}
      </motion.div>
    </main>
    <footer className="site-footer"><span>afterglow.</span><span lang="en">Your own corner of the internet.</span></footer>
    {!cloud && <p role="alert" className="toast">Облачная конфигурация Afterglow недоступна.</p>}
    {notice && <div className="toast-region" role="status"><div className="toast">{notice}</div></div>}
    {sharing && <ShareProfile handle={sharing} onClose={() => setSharing(undefined)} />}
    {importOpen && legacy && !publicMode && <ImportProfile profile={legacy} replace={Boolean(record)}
      onClose={() => setImportOpen(false)} onImport={importProfile} />}
    {deletionOpen && <DeleteDialog retry onClose={() => setDeletionOpen(false)} onDeleted={signedOut} />}
  </div></MotionConfig>
}
