import { useEffect, useRef, useState } from 'react'

export type Page = 'home' | 'music' | 'editor' | 'account' | 'discover'
export const paths: Record<Page, string> = { home: '#/', music: '#/music', editor: '#/editor', account: '#/account', discover: '#/discover' }

export function useRoute(beforeHistoryNavigation?: () => boolean) {
  const [hash, setHash] = useState(window.location.hash)
  const latestHash = useRef(hash)
  const beforeNavigation = useRef(beforeHistoryNavigation)
  beforeNavigation.current = beforeHistoryNavigation
  useEffect(() => {
    const update = () => {
      const next = window.location.hash
      if (next === latestHash.current) return
      if (beforeNavigation.current && !beforeNavigation.current()) {
        const restore = latestHash.current || paths.home
        window.history.pushState({ afterglowBack: true }, '', restore)
        latestHash.current = restore
        setHash(restore)
        return
      }
      latestHash.current = next
      setHash(next)
    }
    window.addEventListener('hashchange', update)
    window.addEventListener('popstate', update)
    return () => {
      window.removeEventListener('hashchange', update)
      window.removeEventListener('popstate', update)
    }
  }, [])
  const publicMode = /^#\/(?:profile|post)(?:\/|$)/.test(hash)
  const page = (Object.keys(paths) as Page[]).find((entry) => paths[entry] === hash.split('?')[0]) ?? 'home'

  function open(nextHash: string, replace = false) {
    if (window.location.hash === nextHash) return
    const method = replace ? 'replaceState' : 'pushState'
    window.history[method]({ afterglowBack: !replace }, '', nextHash)
    latestHash.current = nextHash
    setHash(nextHash)
  }
  function navigate(next: Page, replace = false) { open(paths[next], replace) }
  function back() {
    if (window.history.state?.afterglowBack) window.history.back()
    else navigate('home', true)
  }

  return { hash, page, publicMode, navigate, open, back }
}
