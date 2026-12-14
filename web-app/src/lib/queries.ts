import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { epochDay, isoDate } from './dates'
import { isDoneOn, isRecurring, toggledOn } from './checklist'
import type {
  CalendarEvent, CalendarEventInput, ChecklistInput, ChecklistItem, ProductivitySession, SessionStats, SleepAudioEvent, SleepRecord, SleepStats, WeeklyInsight,
} from './types'

const range = (start: Date, end: Date) => `start=${isoDate(start)}&end=${isoDate(end)}`

// Query-key roots double as the SSE invalidation targets (see sse.ts).
export const keys = {
  me: ['me'] as const,
  calendar: (s: string, e: string) => ['calendar', s, e] as const,
  checklist: (s: string, e: string) => ['checklist', s, e] as const,
  sleep: (s: string, e: string) => ['sleep', s, e] as const,
  sessions: (s: string, e: string) => ['sessions', s, e] as const,
  sessionStats: (r: string) => ['sessionStats', r] as const,
  weeklyInsight: ['weeklyInsight'] as const,
}

export function useCalendar(start: Date, end: Date) {
  return useQuery({
    queryKey: keys.calendar(isoDate(start), isoDate(end)),
    queryFn: () => api.get<CalendarEvent[]>(`/calendar?${range(start, end)}`),
  })
}

export function useChecklist(start: Date, end: Date) {
  return useQuery({
    queryKey: keys.checklist(isoDate(start), isoDate(end)),
    queryFn: () => api.get<ChecklistItem[]>(`/checklist?${range(start, end)}`),
  })
}

export function useSleep(start: Date, end: Date) {
  return useQuery({
    queryKey: keys.sleep(isoDate(start), isoDate(end)),
    queryFn: () => api.get<SleepRecord[]>(`/sleep?${range(start, end)}`),
  })
}

export function useSessions(start: Date, end: Date) {
  return useQuery({
    queryKey: keys.sessions(isoDate(start), isoDate(end)),
    queryFn: () => api.get<ProductivitySession[]>(`/sessions?${range(start, end)}`),
  })
}

export function useSessionStats(r: 'week' | 'month' = 'week') {
  return useQuery({
    queryKey: keys.sessionStats(r),
    queryFn: () => api.get<SessionStats>(`/sessions/stats?range=${r}`),
  })
}

export function useWeeklyInsight() {
  return useQuery({
    queryKey: keys.weeklyInsight,
    queryFn: () => api.post<WeeklyInsight>('/ai/weekly-insight'),
    // Bedrock-backed and quota-limited: never auto-refetch, never retry a 429.
    staleTime: Infinity,
    retry: false,
  })
}

/** Tick / untick a checklist item for `day`, optimistically. Recurring items
 *  use the per-day completion endpoints so a tick on one day never clobbers
 *  another; one-offs use complete / uncomplete. */
export function useToggleChecklist(queryKey: readonly unknown[], day: Date) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (item: ChecklistItem) => {
      const done = isDoneOn(item, day)
      if (isRecurring(item)) {
        const e = epochDay(day)
        return api.post<ChecklistItem>(`/checklist/${item.id}/${done ? 'uncomplete-on' : 'complete-on'}/${e}`)
      }
      return api.post<ChecklistItem>(`/checklist/${item.id}/${done ? 'uncomplete' : 'complete'}`)
    },
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey })
      const prev = qc.getQueryData<ChecklistItem[]>(queryKey)
      qc.setQueryData<ChecklistItem[]>(queryKey, (list) =>
        list?.map((i) => (i.id === item.id ? toggledOn(i, day) : i)),
      )
      return { prev }
    },
    onError: (_e, _item, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['checklist'] }),
  })
}


export function useSaveChecklist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ChecklistInput }) =>
      id
        ? api.put<ChecklistItem>(`/checklist/${id}`, { ...input, completed: null, last_completed_epoch_day: null })
        : api.post<ChecklistItem>('/checklist', input),
    onSettled: () => qc.invalidateQueries({ queryKey: ['checklist'] }),
  })
}

export function useDeleteChecklist() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.del(`/checklist/${id}`),
    onSettled: () => qc.invalidateQueries({ queryKey: ['checklist'] }),
  })
}

export function useCreateCalendarEvent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CalendarEventInput) => api.post<CalendarEvent>('/calendar', body),
    onSettled: () => qc.invalidateQueries({ queryKey: ['calendar'] }),
  })
}

/** Create, or update an event. Editing a recurring event edits the SERIES:
 *  the list shows expanded occurrences, so the edited occurrence's time
 *  change is applied as a delta to the master row (fetched with
 *  expand=false) — otherwise saving would move the series start to this
 *  occurrence and drop earlier ones. */
export function useSaveEvent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ existing, input }: { existing?: CalendarEvent; input: CalendarEventInput }) => {
      if (!existing) return api.post<CalendarEvent>('/calendar', input)
      if (!existing.is_recurring) return api.put<CalendarEvent>(`/calendar/${existing.id}`, input)
      const day = isoDate(new Date(existing.start_time))
      const masters = await api.get<CalendarEvent[]>(`/calendar?start=${day}&end=${day}&expand=false`)
      const master = masters.find((m) => m.id === existing.id)
      if (!master) throw new Error('Recurring event not found')
      const shift = (masterTs: string, oldTs: string, newTs: string) =>
        new Date(new Date(masterTs).getTime() + (new Date(newTs).getTime() - new Date(oldTs).getTime())).toISOString()
      return api.put<CalendarEvent>(`/calendar/${existing.id}`, {
        ...input,
        start_time: shift(master.start_time, existing.start_time, input.start_time),
        end_time: shift(master.end_time, existing.end_time, input.end_time),
        is_recurring: true,
        recurrence_rule: master.recurrence_rule,
      })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['calendar'] }),
  })
}

/** Delete an event; with `occurrenceDate` only that day of a recurring series. */
export function useDeleteEvent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, occurrenceDate }: { id: string; occurrenceDate?: string }) =>
      api.del(`/calendar/${id}${occurrenceDate ? `?occurrence_date=${occurrenceDate}` : ''}`),
    onSettled: () => qc.invalidateQueries({ queryKey: ['calendar'] }),
  })
}

/** Mark a finished event done / not done. Recurring occurrences share an id,
 *  so the optimistic flip matches id + start, and the server call is
 *  per-occurrence (only is_done is honoured there). */
export function useToggleEventDone(queryKey: readonly unknown[]) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (e: CalendarEvent) => {
      const body: CalendarEventInput = {
        title: e.title,
        description: e.description ?? null,
        start_time: e.start_time,
        end_time: e.end_time,
        category: e.category,
        priority: e.priority,
        is_recurring: e.is_recurring,
        recurrence_rule: e.recurrence_rule ?? null,
        color: e.color,
        is_done: !e.is_done,
        reminder_minutes: null, // COALESCE keeps the stored reminders
      }
      const q = e.is_recurring ? `?occurrence_date=${isoDate(new Date(e.start_time))}` : ''
      return api.put<CalendarEvent>(`/calendar/${e.id}${q}`, body)
    },
    onMutate: async (e) => {
      await qc.cancelQueries({ queryKey })
      const prev = qc.getQueryData<CalendarEvent[]>(queryKey)
      qc.setQueryData<CalendarEvent[]>(queryKey, (list) =>
        list?.map((x) => (x.id === e.id && (!e.is_recurring || x.start_time === e.start_time) ? { ...x, is_done: !e.is_done } : x)),
      )
      return { prev }
    },
    onError: (_err, _e, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['calendar'] }),
  })
}

export function useSleepStats(range: 'week' | 'month') {
  return useQuery({
    queryKey: ['sleep', 'stats', range],
    queryFn: () => api.get<SleepStats>(`/sleep/stats?range=${range}`),
  })
}

export function useSleepAudio(recordId: string | undefined) {
  return useQuery({
    queryKey: ['sleepAudio', recordId],
    queryFn: () => api.get<SleepAudioEvent[]>(`/sleep-audio-events?sleep_record_id=${recordId}`),
    enabled: !!recordId,
  })
}

export function useDeleteClip() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (eventId: string) => api.del(`/sleep-audio-events/${eventId}/clip`),
    onSettled: () => qc.invalidateQueries({ queryKey: ['sleepAudio'] }),
  })
}
