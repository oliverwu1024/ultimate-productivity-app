import type { ReactNode } from 'react'
import { LanguageSelect, Logo, ThemeToggle } from './Controls'

/** Signed-out pages: a single centred Bento tile with the brand above it. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <header className="flex items-center justify-between gap-3 px-4 pt-6 sm:px-8">
        <Logo />
        <div className="flex items-center gap-3">
          <LanguageSelect />
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[420px] rounded-tile border border-line bg-card p-7 sm:p-9">{children}</div>
      </main>
    </div>
  )
}

export const inputClass =
  'mt-1.5 h-12 w-full rounded-2xl border border-line bg-bg px-4 text-[15px] text-text outline-none focus:border-brand focus:ring-2 focus:ring-brand/25'

export const primaryButtonClass =
  'flex h-12 w-full items-center justify-center rounded-full bg-nav-on text-[15px] font-semibold text-on-nav-on disabled:opacity-60'
