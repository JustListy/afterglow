/** Decorative placeholders preserve the structure of result rows during loading. */
export function GlassSkeleton() {
  return <div className="glass-skeleton" aria-hidden="true">
    {[0, 1].map((row) => <div className="glass-skeleton-row" key={row}>
      <i /><div><span /><span /></div>
    </div>)}
  </div>
}
