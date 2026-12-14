import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { API_BASE, auth } from './api'

/** Which query roots each SyncEvent type touches. SleepAudioClipsChanged only
 *  matters to the Sleep page's per-night event list. */
const TARGETS: Record<string, string[]> = {
  Calendar: ['calendar'],
  Checklist: ['checklist'],
  Sleep: ['sleep'],
  Session: ['sessions', 'sessionStats'],
  SleepAudioClipsChanged: ['sleepAudio'],
}

function targetsFor(type: string): string[] {
  if (type in TARGETS) return TARGETS[type]
  const root = type.replace(/(Created|Updated|Deleted)$/, '')
  return TARGETS[root] ?? []
}

const DEBOUNCE_MS = 500
const RETRY_MS = 5_000

/** Trade the JWT for a single-use ticket, so the bearer token never lands in
 *  the EventSource URL (history, CloudFront logs, Referer). */
async function fetchTicket(): Promise<string | null> {
  const token = auth.token()
  if (!token) return null
  try {
    const r = await fetch(`${API_BASE}/sync/ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!r.ok) return null
    return ((await r.json()) as { ticket: string }).ticket
  } catch {
    return null
  }
}

/** Opens the realtime channel while mounted and invalidates the affected
 *  queries. A burst of events (Android catch-up sync can send 50+ in a
 *  second) is coalesced into one invalidation per query root. */
export function useSyncEvents(): boolean {
  const qc = useQueryClient()
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    let source: EventSource | null = null
    let retryTimer: number | undefined
    let debounceTimer: number | undefined
    let stopped = false
    const pending = new Set<string>()

    const flush = () => {
      for (const root of pending) void qc.invalidateQueries({ queryKey: [root] })
      pending.clear()
    }

    const open = async () => {
      const ticket = await fetchTicket()
      if (stopped) return
      if (!ticket) {
        retryTimer = window.setTimeout(open, RETRY_MS)
        return
      }
      const es = new EventSource(`${API_BASE}/sync/events?ticket=${encodeURIComponent(ticket)}`)
      source = es
      es.onopen = () => setConnected(true)
      es.onmessage = (ev) => {
        let type: string | undefined
        try { type = (JSON.parse(ev.data) as { type?: string }).type } catch { return }
        if (!type) return // keep-alives, lag markers
        for (const t of targetsFor(type)) pending.add(t)
        window.clearTimeout(debounceTimer)
        debounceTimer = window.setTimeout(flush, DEBOUNCE_MS)
      }
      // The ticket is single-use, so the browser's own auto-retry can never
      // succeed: close now and reconnect once with a fresh ticket.
      es.onerror = () => {
        if (source !== es) return
        es.close()
        source = null
        setConnected(false)
        if (!stopped) retryTimer = window.setTimeout(open, RETRY_MS)
      }
    }

    void open()
    return () => {
      stopped = true
      source?.close()
      window.clearTimeout(retryTimer)
      window.clearTimeout(debounceTimer)
    }
  }, [qc])

  return connected
}
