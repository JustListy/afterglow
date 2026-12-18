import { Sparkle } from 'lucide-react'

export function GlassLoading({ message, initial = false }: { message: string; initial?: boolean }) {
  return <section className={initial ? 'app-loading' : 'editor-card glass-loading'} aria-busy="true">
    <Sparkle aria-hidden="true" fill="currentColor" className="glass-loading-mark" />
    <span aria-hidden="true" className="glass-loading-brand">afterglow.</span>
    <p role="status">{message}</p>
    {!initial && <div aria-hidden="true" className="loading-bars"><span /><span /><span /></div>}
  </section>
}
