import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { AuthLayout, inputClass, primaryButtonClass } from '@/components/AuthLayout'
import { api, ApiError } from '@/lib/api'
import { useOneTimeToken } from '@/lib/useOneTimeToken'

export function ResetPassword() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const token = useOneTimeToken('/reset')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!done) return
    const id = window.setTimeout(() => navigate('/login', { replace: true }), 2000)
    return () => window.clearTimeout(id)
  }, [done, navigate])

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting) return
    if (!token) return setError(t('auth.err_token_missing'))
    if (pw !== pw2) return setError(t('auth.err_passwords_mismatch'))
    setSubmitting(true)
    setError(null)
    try {
      await api.post('/auth/password/reset', { token, new_password: pw })
      setDone(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <h1 className="font-display text-3xl font-bold tracking-tighter text-brand">{t('auth.reset_title')}</h1>
      {done ? (
        <p role="status" className="mt-5 rounded-2xl bg-tint-3 px-4 py-3 text-[15px]">{t('auth.reset_success')}</p>
      ) : (
        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-5">
          <label className="block text-sm font-semibold">
            {t('auth.new_password')}
            <input type="password" required autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputClass} />
          </label>
          <label className="block text-sm font-semibold">
            {t('auth.confirm_new_password')}
            <input type="password" required autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className={inputClass} />
          </label>
          <p className="-mt-2 text-sm text-muted">{t('auth.password_hint')}</p>
          {error && <p role="alert" className="rounded-2xl bg-tint-2 px-4 py-3 text-sm text-danger">{error}</p>}
          <button type="submit" disabled={submitting} className={primaryButtonClass}>{submitting ? t('common.saving') : t('auth.update_password')}</button>
          <Link to="/login" className="text-center text-sm font-semibold text-muted hover:text-text">← {t('auth.back_to_sign_in')}</Link>
        </form>
      )}
    </AuthLayout>
  )
}
