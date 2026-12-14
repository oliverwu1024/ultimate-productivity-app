import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import type { ParseEventResponse } from '@/lib/types'
import { Modal } from './Modal'
import { buttonClass, fieldClass } from './styles'

/** §9.5 natural-language quick add. Hands the parsed fields back to the
 *  caller, which opens its normal edit dialog prefilled for review. */
export function AiParseDialog({
  surface, onParsed, onClose,
}: {
  surface: 'checklist' | 'calendar'
  onParsed: (r: ParseEventResponse) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const parse = useMutation({
    mutationFn: (input: string) =>
      api.post<ParseEventResponse>('/ai/parse-event', {
        text: input,
        hint: surface,
        now_local: localIsoWithOffset(new Date()),
      }),
    onSuccess: (r) => {
      if ((surface === 'checklist' && r.checklist) || (surface === 'calendar' && r.calendar)) onParsed(r)
    },
  })

  const wrongKind = parse.isSuccess && !(surface === 'checklist' ? parse.data.checklist : parse.data.calendar)
  const error = parse.error instanceof ApiError ? parse.error.message : wrongKind ? t('common.ai_parse_failed') : null

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim() && !parse.isPending) parse.mutate(text.trim())
  }

  return (
    <Modal onClose={onClose} labelledBy="ai-title">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <h2 id="ai-title" className="flex items-center gap-2 font-display text-2xl font-bold">
          <Sparkles size={20} aria-hidden className="text-brand" />
          {t(surface === 'checklist' ? 'ai.title_task' : 'ai.title_event')}
        </h2>
        <p className="text-[15px] text-muted">{t('ai.prompt_hint')}</p>
        <textarea
          rows={3}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t(surface === 'checklist' ? 'ai.ph_task' : 'ai.ph_event')}
          className={fieldClass}
          aria-label={t(surface === 'checklist' ? 'ai.title_task' : 'ai.title_event')}
        />
        {error && <p role="alert" className="rounded-2xl bg-tint-2 px-4 py-3 text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.ghost}>{t('common.cancel')}</button>
          <button type="submit" disabled={parse.isPending || !text.trim()} className={buttonClass.primary}>
            {parse.isPending ? t('ai.generating') : t('ai.generate')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** RFC 3339 with the local offset, like chrono's Local::now().to_rfc3339(). */
function localIsoWithOffset(d: Date): string {
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const p = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0')
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${sign}${p(off / 60)}:${p(off % 60)}`
  )
}
