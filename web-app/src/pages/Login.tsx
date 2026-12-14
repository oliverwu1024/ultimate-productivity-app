import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { AuthLayout, inputClass, primaryButtonClass } from '@/components/AuthLayout'
import { useLogin } from '@/lib/auth'
import { ApiError, auth } from '@/lib/api'

export function Login() {
  const { t } = useTranslation()
  const login = useLogin()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (auth.token()) return <Navigate to="/" replace />

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await login(email, password)
      navigate(from === '/login' ? '/' : from, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? (err.status === 403 ? t('auth.account_suspended') : err.message) : String(err))
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <div>
          <h1 className="font-display text-4xl font-bold tracking-tighter text-brand">{t('auth.sign_in')}</h1>
          <p className="mt-2 text-[15px] text-muted">{t('auth.tagline')}</p>
        </div>
        <label className="block text-sm font-semibold">
          {t('auth.email')}
          <input
            type="email" required autoComplete="email" value={email}
            onChange={(e) => setEmail(e.target.value)} className={inputClass}
          />
        </label>
        <label className="block text-sm font-semibold">
          {t('auth.password')}
          <input
            type="password" required autoComplete="current-password" value={password}
            onChange={(e) => setPassword(e.target.value)} className={inputClass}
          />
        </label>
        {error && (
          <p role="alert" className="rounded-2xl bg-tint-2 px-4 py-3 text-sm text-danger">{error}</p>
        )}
        <button type="submit" disabled={submitting} className={primaryButtonClass}>
          {submitting ? t('auth.signing_in') : t('auth.sign_in')}
        </button>
        <Link to="/forgot-password" className="text-center text-sm font-semibold text-muted hover:text-text">
          {t('auth.forgot_password')}
        </Link>
      </form>
    </AuthLayout>
  )
}
