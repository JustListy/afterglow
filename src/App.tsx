import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowLeft, AudioLines, CircleAlert, CircleCheck, SlidersHorizontal, Sparkle, UserRound } from 'lucide-react'
import { MotionConfig, motion, useReducedMotion } from 'motion/react'
import { GlassActive } from './components/GlassActive'
import { demoProfile } from './features/profile/defaults'
import { ShareDialog } from './features/profile/ShareDialog'
import { decodeSnapshot } from './features/profile/snapshot'
import { imageIds, useImages } from './hooks/useImages'
import { paths, useRoute, type Page } from './hooks/useRoute'
import { EditorPage } from './pages/EditorPage'
import { MusicPage } from './pages/MusicPage'
import { ProfilePage } from './pages/ProfilePage'
import { deleteImages, storeImages } from './services/images'
import { profileRepository, storageKey } from './services/profileRepository'
import { feedback, loadTelegram, syncTelegramInsets, telegram, telegramColors, telegramUser } from './services/telegram'
import { themes, themeStyle } from './themes/themes'
import type { Profile } from './types/profile'

const navigation = [
  { page: 'home', caption: 'Мой профиль', icon: UserRound },
  { page: 'music', caption: 'Музыка', icon: AudioLines },
  { page: 'editor', caption: 'Редактор', icon: SlidersHorizontal },
] as const

export function App() {
  const reducedMotion = useReducedMotion()
  const [loaded, setLoaded] = useState(() => profileRepository.load())
  const [telegramReady, setTelegramReady] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [preview, setPreview] = useState(false)
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState<{ message: string; error: boolean }>()
  const timer = useRef<number | undefined>(undefined)
  const heading = useRef<HTMLElement>(null)
  const firstLocation = useRef(true)
  const { page, publicMode, hash, navigate, back } = useRoute()
  const profile = loaded.profile
  const snapshot = publicMode ? decodeSnapshot(hash) : undefined
  const settings = publicMode ? (snapshot?.theme ?? demoProfile().theme) : profile.theme
  const color = settings.background ?? themes[settings.name].background

  const notify = useCallback((message: string, error = false) => {
    window.clearTimeout(timer.current)
    setNotice({ message, error })
    feedback(error ? 'error' : 'success')
    timer.current = window.setTimeout(() => setNotice(undefined), error ? 6500 : 3500)
  }, [])
  const imageFailure = useCallback((message: string) => notify(message, true), [notify])
  const images = useImages(publicMode ? undefined : profile, imageFailure)

  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        setLoaded(profileRepository.load())
        setRevision((previous) => previous + 1)
      }
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  useEffect(() => {
    let active = true
    let unsubscribe: (() => void) | undefined
    void loadTelegram().then((api) => {
      if (!active || !api) return
      api.ready()
      api.expand()
      const update = () => syncTelegramInsets(api)
      update()
      const events = ['safeAreaChanged', 'contentSafeAreaChanged', 'viewportChanged']
      for (const event of events) api.onEvent?.(event, update)
      unsubscribe = () => {
        for (const event of events) api.offEvent?.(event, update)
        delete document.documentElement.dataset.telegram
      }
      setTelegramReady(true)
    })
    return () => { active = false; unsubscribe?.() }
  }, [])
  useEffect(() => {
    const metadata = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (metadata) metadata.content = color
    if (telegramReady) telegramColors(color)
  }, [color, telegramReady])
  useEffect(() => {
    const button = telegramReady ? telegram()?.BackButton : undefined
    if (!button) return
    if ((!publicMode && page === 'home') && !sharing) {
      button.hide()
      return
    }
    const handle = () => {
      const dialog = Array.from(document.querySelectorAll('dialog[open]')).at(-1)
      if (dialog) dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (preview) setPreview(false)
      else if (window.history.state?.afterglowBack) window.history.back()
      else window.location.replace(paths.home)
    }
    button.onClick(handle)
    button.show()
    return () => { button.offClick(handle); button.hide() }
  }, [telegramReady, page, publicMode, sharing, preview])
  useEffect(() => {
    window.scrollTo(0, 0)
    if (firstLocation.current) firstLocation.current = false
    else heading.current?.focus({ preventScroll: true })
  }, [hash])

  async function save(next: Profile, uploads: ReadonlyMap<string, Blob> = new Map()) {
    async function persist() {
      const previous = profileRepository.load().profile
      try {
        await storeImages(uploads)
      } catch {
        throw new Error('Не удалось сохранить изображения. Проверьте, есть ли место в хранилище браузера.')
      }
      let saved: Profile
      try {
        saved = profileRepository.save(next)
      } catch (error) {
        await deleteImages([...uploads.keys()]).catch(() => undefined)
        throw error
      }
      const retained = new Set(imageIds(saved))
      const unused = imageIds(previous).filter((id) => !retained.has(id))
      setLoaded({ profile: saved })
      await deleteImages(unused).catch(() => imageFailure('Профиль сохранён. Старые изображения пока не удалось убрать из хранилища.'))
    }
    if (navigator.locks) await navigator.locks.request('afterglow.profile', persist)
    else await persist()
  }

  function go(next: Page) {
    setPreview(false)
    setSharing(false)
    if (next !== page || publicMode) feedback()
    navigate(next)
  }
  function follow(event: MouseEvent<HTMLAnchorElement>, next: Page) {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    go(next)
  }

  return <MotionConfig reducedMotion="user"><div className="app" style={themeStyle(settings)}>
    <header className="site-header">
      <div className="site-header-inner">
        <a className="brand" aria-label="Afterglow — мой профиль" href={paths.home} onClick={(event) => follow(event, 'home')}><Sparkle size={26} fill="currentColor" /> <span>afterglow<span>.</span></span></a>
        {!publicMode ? <nav className="navigation" aria-label="Основная навигация">
          {navigation.map(({ page: item, caption, icon: Icon }) => <a key={item} href={paths[item]} aria-current={item === page ? 'page' : undefined} onClick={(event) => follow(event, item)}>{item === page && <GlassActive group="main" />}<Icon size={19} /> <span>{caption}</span></a>)}
        </nav> : <a className="button secondary" href={paths.home} onClick={(event) => follow(event, 'home')}><ArrowLeft size={16} /> Свой профиль</a>}
      </div>
    </header>
    <main className="site-main" id="content" tabIndex={-1} ref={heading}>
      {loaded.warning && !publicMode && <p className="public-banner" role="alert"><CircleAlert size={18} /> {loaded.warning}</p>}
      <motion.div key={publicMode ? hash : page} initial={reducedMotion ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 38, mass: .65 }}>
        {publicMode ? snapshot ? <ProfilePage mode="public" profile={snapshot} images={images} />
          : <section className="editor-card"><h1>Снимок не открылся</h1><p>Проверьте ссылку или попросите владельца профиля отправить её снова.</p><a className="button secondary" href={paths.home} onClick={(event) => follow(event, 'home')}>Мой профиль</a></section>
          : <>
            {page === 'home' && <ProfilePage profile={profile} images={images} onEdit={() => go('editor')} onShare={() => setSharing(true)} onMusic={() => go('music')} />}
            {page === 'music' && <MusicPage profile={profile} images={images} onSave={save} notify={notify} />}
            {page === 'editor' && <EditorPage key={revision} profile={profile} images={images} telegramUser={telegramReady ? telegramUser() : undefined}
              preview={preview} onPreview={setPreview} onSave={async (next, uploads) => {
                await save(next, uploads)
                notify('Профиль сохранён.')
                go('home')
              }} onReset={async () => {
                await save(demoProfile())
                setRevision((previous) => previous + 1)
                notify('Демонстрационные данные восстановлены.')
              }} />}
          </>}
      </motion.div>
    </main>
    <footer className="site-footer"><span>afterglow.</span><span lang="en">Your own corner of the internet.</span>
      {!publicMode && page !== 'home' && <button className="text-button" onClick={back}><ArrowLeft size={15} /> Назад</button>}
    </footer>
    {sharing && !publicMode && page === 'home' && <ShareDialog profile={profile} onClose={() => setSharing(false)} onSuccess={notify} />}
    <div className="toast-region" role="status" aria-live="polite">{notice && <div className={`toast ${notice.error ? 'toast-error' : ''}`}>
      {notice.error ? <CircleAlert size={19} /> : <CircleCheck size={19} />}{notice.message}
    </div>}</div>
  </div></MotionConfig>
}
