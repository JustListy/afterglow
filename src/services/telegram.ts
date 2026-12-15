type Insets = { top: number; right: number; bottom: number; left: number }
type TelegramUser = { first_name?: string; last_name?: string; username?: string }
type TelegramApp = {
  initData?: string
  initDataUnsafe?: { user?: TelegramUser; start_param?: string }
  platform?: string
  ready: () => void
  expand: () => void
  openLink?: (url: string) => void
  isVersionAtLeast?: (version: string) => boolean
  setHeaderColor?: (color: string) => void
  setBackgroundColor?: (color: string) => void
  setBottomBarColor?: (color: string) => void
  safeAreaInset?: Insets
  contentSafeAreaInset?: Insets
  onEvent?: (event: string, listener: () => void) => void
  offEvent?: (event: string, listener: () => void) => void
  BackButton?: { show(): void; hide(): void; onClick(callback: () => void): void; offClick(callback: () => void): void }
  HapticFeedback?: { selectionChanged(): void; notificationOccurred(type: 'success' | 'error'): void }
}

declare global {
  interface Window { Telegram?: { WebApp?: TelegramApp } }
}

export function telegram() {
  const api = window.Telegram?.WebApp
  return api?.platform && api.platform !== 'unknown' ? api : undefined
}

let loading: Promise<TelegramApp | undefined> | undefined

export function loadTelegram() {
  if (telegram()) return Promise.resolve(telegram())
  const match = /(?:^#|[?&])tgWebApp(?:Data|Platform|Version)=/.test(window.location.hash)
    || /[?&]tgWebApp(?:Data|Platform|Version)=/.test(window.location.search)
  let launched = match
  try {
    if (match) sessionStorage.setItem('afterglow.telegram-session', '1')
    launched ||= sessionStorage.getItem('afterglow.telegram-session') === '1'
  } catch { /* Telegram can still initialize without browser storage. */ }
  if (!launched) return Promise.resolve(undefined)
  loading ??= new Promise((resolve) => {
    const script = document.createElement('script')
    script.src = 'https://telegram.org/js/telegram-web-app.js'
    script.onload = () => resolve(telegram())
    script.onerror = () => resolve(undefined)
    document.head.append(script)
  })
  return loading
}

export function syncTelegramInsets(api: TelegramApp) {
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const amount = (api.safeAreaInset?.[side] ?? 0) + (api.contentSafeAreaInset?.[side] ?? 0)
    document.documentElement.style.setProperty(`--tg-inset-${side}`, `${Math.max(0, amount)}px`)
  }
  document.documentElement.dataset.telegram = 'true'
}

export function telegramUser() {
  const user = telegram()?.initDataUnsafe?.user
  if (!user) return
  return { name: [user.first_name, user.last_name].filter(Boolean).join(' ').trim(), handle: user.username ?? '' }
}

export function feedback(type?: 'success' | 'error') {
  const api = telegram()
  if (!api?.isVersionAtLeast?.('6.1')) return
  if (type) api.HapticFeedback?.notificationOccurred(type)
  else api.HapticFeedback?.selectionChanged()
}

export function telegramColors(color: string) {
  const api = telegram()
  if (!api) return
  if (api.isVersionAtLeast?.('6.9')) api.setHeaderColor?.(color)
  if (api.isVersionAtLeast?.('6.1')) api.setBackgroundColor?.(color)
  if (api.isVersionAtLeast?.('7.10')) api.setBottomBarColor?.(color)
}

export function openMusicLink(event: { preventDefault(): void }, value: string) {
  const open = telegram()
  if (!open?.openLink) return
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return
    open.openLink(url.href)
    event.preventDefault()
  } catch { /* Fall back to the browser link. */ }
}
