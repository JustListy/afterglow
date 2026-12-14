import { useEffect, useState } from 'react'

export type Page = 'home' | 'music' | 'editor'
export const paths: Record<Page, string> = { home: '#/', music: '#/music', editor: '#/editor' }

export function useRoute() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const update = () => setHash(window.location.hash)
    window.addEventListener('hashchange', update)
    window.addEventListener('popstate', update)
    return () => {
      window.removeEventListener('hashchange', update)
      window.removeEventListener('popstate', update)
    }
  }, [])
  const publicMode = /^#\/profile(?:\/|$)/.test(hash)
  const page = hash === paths.music ? 'music' : hash === paths.editor ? 'editor' : 'home'

  function navigate(next: Page, replace = false) {
    if (window.location.hash === paths[next]) return
    const method = replace ? 'replaceState' : 'pushState'
    window.history[method]({ afterglowBack: !replace }, '', paths[next])
    setHash(paths[next])
  }
  function back() {
    if (window.history.state?.afterglowBack) window.history.back()
    else navigate('home', true)
  }

  return { hash, page, publicMode, navigate, back }
}
