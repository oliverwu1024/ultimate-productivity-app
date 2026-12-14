import { useTranslation } from 'react-i18next'
import { Tile } from '@/components/Tile'

export function Placeholder({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation()
  return (
    <Tile>
      <h1 className="font-display text-3xl font-bold text-brand">{t(titleKey)}</h1>
      <p className="mt-2 text-muted">Not ported to the new dashboard yet.</p>
    </Tile>
  )
}
