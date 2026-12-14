export function Artwork({ seed, url, className = '' }: { seed: string; url?: string; className?: string }) {
  const palettes = ['wine', 'dusk', 'moss', 'electric', 'ash']
  const fixed: Record<string, number> = { 'after-dark': 0, blonde: 2, currents: 1, am: 4, weeknd: 0, joji: 1, arctic: 3, cas: 4 }
  const picked = fixed[seed] ?? Array.from(seed).reduce((sum, char) => sum + char.codePointAt(0)!, 0) % palettes.length
  return <span className={`artwork art-${palettes[picked]} ${className}`} aria-hidden="true">
    {url ? <img loading="lazy" src={url} alt="" /> : <i />}
  </span>
}
