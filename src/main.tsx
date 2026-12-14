import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource/space-mono/latin-400.css'
import './styles.css'
const connectedBuild = Boolean(import.meta.env.VITE_SUPABASE_URL?.trim() || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim())
  || (!import.meta.env.DEV && import.meta.env.VITE_CONNECTED_BUILD === 'true')
const Root = connectedBuild
  ? lazy(async () => ({ default: (await import('./ConnectedApp')).ConnectedApp }))
  : lazy(async () => ({ default: (await import('./App')).App }))

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p className="site-main" style={{ color: '#F0EDF5' }} role="status">Загружаем Afterglow…</p>}>
    <Root />
  </Suspense>,
)
