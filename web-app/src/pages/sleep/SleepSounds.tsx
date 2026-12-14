import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pause, Play, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import { Tile } from '@/components/Tile'
import { ConfirmDialog } from '@/components/Modal'
import { fetchBlobUrl } from '@/lib/api'
import { addDays, isoDate } from '@/lib/dates'
import { EVENT_COLOR, EVENT_LABEL, sleepDay } from '@/lib/sleep'
import { useDeleteClip, useSleepAudio } from '@/lib/queries'
import type { SleepAudioEvent, SleepRecord } from '@/lib/types'
import { useToday } from '@/lib/clock'

const timeWithSeconds = (ts: string) => new Date(ts).toLocaleTimeString('en-GB', { hour12: false })
const clipLength = (ms?: number | null) => (ms ? `${Math.round(ms / 1000)}s` : '')

/** §10 sounds from the most recent night. Labels + times are always
 *  uploaded; a Pro clip (`has_clip`) streams through the backend proxy. */
export function SleepSounds({ record }: { record: SleepRecord }) {
  const { t, i18n } = useTranslation()
  const { data } = useSleepAudio(record.id)
  const [playing, setPlaying] = useState<string | null>(null)
  const today = useToday()
  const events = [...(data ?? [])].sort((a, b) => a.started_at.localeCompare(b.started_at))
  if (events.length === 0) return null

  const night = sleepDay(record.actual_bedtime)
  const label = night === isoDate(addDays(today, -1)) || night === isoDate(today)
    ? t('slp.last_night')
    : new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${night}T12:00`))
  const count = (type: string) => events.filter((e) => e.event_type === type).length
  const anyClips = events.some((e) => e.has_clip)

  const nextClipAfter = (id: string) => {
    const i = events.findIndex((e) => e.id === id)
    return events.slice(i + 1).find((e) => e.has_clip)?.id ?? null
  }

  return (
    <Tile className="flex flex-col gap-4 border border-line bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-2xl font-bold">{t('slp.sleep_sounds')} — {label}</h2>
        <span className="text-sm text-muted">{anyClips ? t('slp.clips_expire') : t('slp.detection_only')}</span>
      </div>
      <div className="flex flex-wrap gap-2 text-sm font-semibold">
        {([['snore', 'slp.count_snore'], ['cough', 'slp.count_cough'], ['sleep_talk', 'slp.count_talk']] as const).map(([type, key]) => (
          <span key={type} className="flex items-center gap-2 rounded-full bg-bg px-3.5 py-1.5">
            <span className="size-2.5 rounded-full" style={{ background: EVENT_COLOR[type] }} aria-hidden />
            {t(key, { count: count(type) })}
          </span>
        ))}
      </div>
      <ul className="flex max-h-[28rem] flex-col gap-1.5 overflow-y-auto pr-1">
        {events.map((e) => (
          <EventRow
            key={e.id}
            event={e}
            open={playing === e.id}
            onToggle={() => setPlaying((p) => (p === e.id ? null : e.id))}
            onEnded={() => setPlaying(nextClipAfter(e.id))}
          />
        ))}
      </ul>
    </Tile>
  )
}

function EventRow({ event, open, onToggle, onEnded }: { event: SleepAudioEvent; open: boolean; onToggle: () => void; onEnded: () => void }) {
  const { t } = useTranslation()
  const color = EVENT_COLOR[event.event_type] ?? EVENT_COLOR.snore
  return (
    <li className={clsx('rounded-2xl transition-colors', open ? 'bg-bg' : 'hover:bg-bg/60')}>
      <button
        type="button"
        disabled={!event.has_clip}
        aria-expanded={event.has_clip ? open : undefined}
        onClick={onToggle}
        className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left disabled:cursor-default"
      >
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
        <span className="w-20 shrink-0 font-display text-sm font-bold tabular-nums">{timeWithSeconds(event.started_at)}</span>
        <span className="flex-1 text-[15px] font-medium">{t(EVENT_LABEL[event.event_type] ?? 'slp.event_other')}</span>
        {event.has_clip ? (
          <span className="flex items-center gap-1.5 text-sm font-semibold text-brand">
            {open ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
            {clipLength(event.clip_duration_ms)}
          </span>
        ) : (
          <span className="text-xs text-muted italic">{t('slp.no_clip')}</span>
        )}
      </button>
      {open && event.has_clip && <Player event={event} onEnded={onEnded} />}
    </li>
  )
}

function Player({ event, onEnded }: { event: SleepAudioEvent; onEnded: () => void }) {
  const { t } = useTranslation()
  const remove = useDeleteClip()
  const [src, setSrc] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)

  // Bytes come through the authenticated proxy and play from a blob: URL
  // (the dashboard CSP must allow media-src blob:).
  useEffect(() => {
    let url: string | null = null
    let cancelled = false
    fetchBlobUrl(`/sleep-audio-events/${event.id}/clip-bytes`, 'audio/mp4')
      .then((u) => {
        if (cancelled) URL.revokeObjectURL(u)
        else setSrc((url = u))
      })
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [event.id])

  return (
    <div className="flex flex-col gap-2 px-3 pb-3">
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : src ? (
        <audio src={src} controls autoPlay onEnded={onEnded} className="h-10 w-full" />
      ) : (
        <p className="py-2 text-sm text-muted">{t('slp.loading_clip')}</p>
      )}
      <div className="flex items-center justify-between gap-3 text-xs text-muted">
        <span>{t('slp.confidence', { pct: Math.round(event.peak_confidence * 100) })}</span>
        <button type="button" onClick={() => setConfirm(true)} disabled={remove.isPending} className="flex min-h-9 items-center gap-1.5 rounded-full px-3 font-semibold text-danger hover:bg-tint-2">
          <Trash2 size={14} aria-hidden />{remove.isPending ? t('slp.deleting') : t('slp.delete_clip')}
        </button>
      </div>
      {confirm && (
        <ConfirmDialog
          title={t('slp.delete_confirm')}
          confirmLabel={t('common.delete')}
          cancelLabel={t('common.cancel')}
          danger
          onConfirm={() => { setConfirm(false); remove.mutate(event.id) }}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  )
}
