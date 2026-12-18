import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource/space-mono/latin-400.css'
import './styles.css'
import './styles/liquid-glass.css'
import { GlassLoading } from './components/GlassLoading'
const connectedBuild = Boolean(import.meta.env.VITE_SUPABASE_URL?.trim() || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim())
  || (!import.meta.env.DEV && import.meta.env.VITE_CONNECTED_BUILD === 'true')
const Root = connectedBuild
  ? lazy(async () => ({ default: (await import('./ConnectedApp')).ConnectedApp }))
  : lazy(async () => ({ default: (await import('./App')).App }))

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<GlassLoading message="Загружаем Afterglow…" initial />}>
    <Root />
  </Suspense>,
)
