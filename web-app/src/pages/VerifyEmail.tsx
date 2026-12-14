import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AuthLayout } from '@/components/AuthLayout'
import { api, ApiError, auth } from '@/lib/api'
import { keys } from '@/lib/queries'
import { useOneTimeToken } from '@/lib/useOneTimeToken'

type State = 'verifying' | 'ok' | 'error' | 'no-token'

export function VerifyEmail() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const token = useOneTimeToken('/verify-email')
  const [state, setState] = useState<State>(token ? 'verifying' : 'no-token')
  const [message, setMessage] = useState<string | null>(null)
  const sent = useRef(false)

  useEffect(() => {
    if (!token || sent.current) return
    sent.current = true // StrictMode double-mount: the token is single-use
    api.post('/auth/verify-email', { token })
      .then(() => {
        setState('ok')
        void qc.invalidateQueries({ queryKey: keys.me })
      })
      .catch((e) => {
        setMessage(e instanceof ApiError ? e.message : null)
        setState('error')
      })
  }, [token, qc])

  const signedIn = !!auth.token()
  const linkClass = 'mt-6 inline-flex h-12 items-center rounded-full bg-nav-on px-6 text-[15px] font-semibold text-on-nav-on'

  return (
    <AuthLayout>
      <h1 className="font-display text-3xl font-bold tracking-tighter text-brand">{t('auth.verify_title')}</h1>
      {state === 'verifying' && <p className="mt-4 text-[15px] text-muted">{t('auth.verifying')}</p>}
      {state === 'ok' && (
        <>
          <p role="status" className="mt-4 text-[15px]">{t('auth.verify_success')}</p>
          <Link to={signedIn ? '/' : '/login'} className={linkClass}>{signedIn ? t('auth.open_dashboard') : t('auth.go_to_sign_in')} →</Link>
        </>
      )}
      {state === 'error' && (
        <>
          <p role="alert" className="mt-4 text-[15px] font-semibold text-danger">{message ?? t('auth.invalid_or_expired')}</p>
          <p className="mt-2 text-sm text-muted">{t('auth.verify_failed_hint')}</p>
          <Link to="/login" className={linkClass}>{t('auth.go_to_sign_in')} →</Link>
        </>
      )}
      {state === 'no-token' && (
        <>
          <p className="mt-4 text-[15px] font-semibold">{t('auth.verify_no_token')}</p>
          <p className="mt-2 text-sm text-muted">{t('auth.verify_no_token_hint')}</p>
          <Link to="/login" className={linkClass}>{t('auth.go_to_sign_in')} →</Link>
        </>
      )}
    </AuthLayout>
  )
}
