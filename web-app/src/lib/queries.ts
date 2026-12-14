import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { epochDay, isoDate } from './dates'
import { isDoneOn, isRecurring, toggledOn } from './checklist'
import type {
  CalendarEvent, CalendarEventInput, ChecklistInput, ChecklistItem, ProductivitySession, SessionStats, SleepRecord, WeeklyInsight,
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
