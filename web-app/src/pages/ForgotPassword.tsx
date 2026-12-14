import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { AuthLayout, inputClass, primaryButtonClass } from '@/components/AuthLayout'
import { api, ApiError } from '@/lib/api'

export function ForgotPassword() {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await api.post('/auth/password/forgot', { email })
      setSent(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const back = (
    <Link to="/login" className="text-center text-sm font-semibold text-muted hover:text-text">
      ← {t('auth.back_to_sign_in')}
    </Link>
  )

  return (
    <AuthLayout>
      <div className="flex flex-col gap-5">
        <h1 className="font-display text-3xl font-bold tracking-tighter text-brand">{t('auth.forgot_title')}</h1>
        {sent ? (
          <>
            <p className="text-[15px] leading-relaxed">{t('auth.forgot_sent_body')}</p>
            <p className="text-sm text-muted">{t('auth.link_expires_1h')}</p>
            {back}
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-5">
            <p className="text-[15px] text-muted">{t('auth.forgot_prompt')}</p>
            <label className="block text-sm font-semibold">
              {t('auth.email')}
              <input
                type="email" required autoComplete="email" value={email}
                onChange={(e) => setEmail(e.target.value)} className={inputClass}
              />
            </label>
            {error && <p role="alert" className="rounded-2xl bg-tint-2 px-4 py-3 text-sm text-danger">{error}</p>}
            <button type="submit" disabled={submitting} className={primaryButtonClass}>
              {submitting ? t('auth.sending') : t('auth.send_reset_link')}
            </button>
            {back}
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
