import { motion, useReducedMotion } from 'motion/react'

/** The indicator is decorative; the link keeps its original accessible name. */
export function GlassActive({ group }: { group: 'main' | 'profile' }) {
  const reducedMotion = useReducedMotion()
  return <motion.span
    aria-hidden="true"
    className="glass-indicator"
    layoutId={`afterglow-glass-${group}`}
    initial={false}
    transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 35, mass: .7 }}
  />
}
