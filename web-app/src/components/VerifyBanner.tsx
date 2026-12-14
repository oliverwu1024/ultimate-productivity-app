import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { MailWarning } from 'lucide-react'
import { api } from '@/lib/api'
import { useMe } from '@/lib/auth'

/** Shown until the account's email is verified (AI features stay locked). */
export function VerifyBanner() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const resend = useMutation({ mutationFn: () => api.post('/auth/verify-email/resend') })
  if (!me || me.email_verified !== false) return null
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-tint-2 px-5 py-3.5 text-[15px] print:hidden">
      <MailWarning size={20} aria-hidden className="shrink-0 text-danger" />
      <p className="min-w-0 flex-1"><strong>{t('auth.verify_title')}</strong> — {t('auth.banner_body')}</p>
      {resend.isSuccess ? (
        <span role="status" className="text-sm font-semibold">{t('auth.banner_sent')}</span>
      ) : (
        <button type="button" onClick={() => resend.mutate()} disabled={resend.isPending} className="h-10 rounded-full border-2 border-danger px-4 text-sm font-semibold text-danger disabled:opacity-60">
          {resend.isPending ? t('auth.sending') : t('auth.resend_email')}
        </button>
      )}
      {resend.error && <span role="alert" className="w-full text-sm text-danger">{resend.error.message}</span>}
    </div>
  )
}
