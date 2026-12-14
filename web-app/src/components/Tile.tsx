import clsx from 'clsx'
import type { ReactNode } from 'react'

/** The Bento building block: a big rounded tile. Default look is a card on
 *  the page background; pass className to recolour (hero, accent, coach). */
export function Tile({ className, children, label }: { className?: string; children: ReactNode; label?: string }) {
  return (
    <section
      aria-label={label}
      className={clsx('min-w-0 rounded-tile p-6 sm:p-7', className ?? 'border border-line bg-card')}
    >
      {children}
    </section>
  )
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('text-[13px] font-semibold tracking-[0.08em] uppercase', className)}>{children}</div>
}
