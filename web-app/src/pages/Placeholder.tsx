import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Tile } from '@/components/Tile'

/** 404 inside the signed-in shell. */
export function Placeholder({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation()
  return (
    <Tile className="border border-line bg-card">
      <h1 className="font-display text-3xl font-bold text-brand">{t(titleKey)}</h1>
      <Link to="/" className="mt-3 inline-block font-semibold text-brand underline underline-offset-4">{t('nav.overview')} →</Link>
    </Tile>
  )
}
