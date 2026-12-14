import type { InstallSource } from '@/lib/types'

export const INSTALL_LABEL: Record<InstallSource, string> = {
  play: 'admin.install_play',
  apk: 'admin.install_apk',
  other: 'admin.install_other',
}

/** "5 minutes ago" in the UI language. */
export function timeAgo(iso: string, lang: string): string {
  const secs = (new Date(iso).getTime() - Date.now()) / 1000
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, size] of units) {
    if (Math.abs(secs) >= size) return rtf.format(Math.round(secs / size), unit)
  }
  return rtf.format(0, 'minute')
}
