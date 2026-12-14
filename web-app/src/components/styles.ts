/** Shared Tailwind class strings for buttons and form fields. */
export const buttonClass = {
  primary:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-nav-on px-5 text-[15px] font-semibold text-on-nav-on disabled:opacity-60',
  outline:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full border-2 border-brand px-5 text-[15px] font-semibold text-brand disabled:opacity-60',
  ghost:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold text-muted hover:text-text disabled:opacity-60',
  dangerGhost:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold text-danger hover:bg-tint-2 disabled:opacity-60',
  danger:
    'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-danger px-5 text-[15px] font-semibold text-white dark:text-[#1A1238] disabled:opacity-60',
}

export const fieldClass =
  'mt-1.5 w-full rounded-2xl border border-line bg-bg px-4 py-2.5 text-[15px] text-text outline-none focus:border-brand focus:ring-2 focus:ring-brand/25'

export const labelClass = 'block text-sm font-semibold'
