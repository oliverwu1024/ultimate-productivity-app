// Wire types — mirror the backend JSON (and the old Leptos structs).

export interface User {
  id: string
  email: string
  created_at: string
  sleep_target_minutes: number
  is_admin: boolean
  email_verified?: boolean
  preferences?: Record<string, unknown> | null
}

export interface AuthResponse {
  token: string
  user: User
}

export interface SleepRecord {
  id: string
  actual_bedtime: string
  actual_wake_time: string
  quality_rating: number
  phone_pickups: number
  is_nap?: boolean
}

export interface ProductivitySession {
  id: string
  tag: string
  duration_minutes: number
  phone_pickups: number
  started_at: string
  completed: boolean
}

export interface SessionStats {
  total_focus_minutes_today: number
  total_focus_minutes_week: number
  sessions_completed_today: number
  sessions_completed_week: number
  current_streak_days: number
  longest_streak_days: number
  avg_phone_pickups_per_session: number
  total_phone_pickups_today: number
  top_tags: { tag: string; total_minutes: number; session_count: number }[]
}

export interface ChecklistItem {
  id: string
  title: string
  due_date: string
  priority: number
  completed: boolean
  recurrence_days_mask?: number
  show_until_due?: boolean
  last_completed_epoch_day?: number | null
  completed_epoch_days?: number[]
  description?: string | null
  estimated_minutes?: number | null
  completed_at?: string | null
  created_at?: string
}

export interface ChecklistInput {
  title: string
  description: string | null
  due_date: string
  estimated_minutes: number | null
  priority: number
  recurrence_days_mask: number
  show_until_due: boolean
}

export type EventCategory = 'study' | 'project' | 'exercise' | 'personal' | 'other'

export type EventPriority = 'high' | 'medium' | 'low'

export interface CalendarEvent {
  id: string
  title: string
  description?: string | null
  start_time: string
  end_time: string
  category: EventCategory
  priority: EventPriority
  is_recurring: boolean
  recurrence_rule?: string | null
  color: string
  is_done?: boolean
  reminder_minutes?: number[] | null
}

export interface WeeklyInsight {
  id: string
  content: string
  generated_at: string
  cached: boolean
}

export interface ParsedChecklistFields {
  title: string
  description?: string | null
  due_date: string
  priority?: number | null
  estimated_minutes?: number | null
}

export interface ParsedCalendarFields {
  title: string
  description?: string | null
  start_time: string
  end_time: string
  category: string
  priority: string
  reminder_minutes?: number[] | null
}

export interface ParseEventResponse {
  kind: string
  calendar?: ParsedCalendarFields | null
  checklist?: ParsedChecklistFields | null
}

export interface CalendarEventInput {
  title: string
  description: string | null
  start_time: string
  end_time: string
  category: EventCategory
  priority: EventPriority
  is_recurring: boolean
  recurrence_rule: string | null
  color: string | null
  is_done: boolean | null
  reminder_minutes: number[] | null
  /** IANA zone the event was created in; omit on update to keep the stored one. */
  event_tz?: string
}

export interface SleepStats {
  avg_duration_minutes: number
  avg_quality: number
  total_records: number
  debt_minutes: number
  extra_minutes: number
  sleep_target_minutes: number
  avg_phone_pickups: number
  nap_count?: number
}

export interface SleepAudioEvent {
  id: string
  sleep_record_id: string
  event_type: 'snore' | 'cough' | 'sleep_talk' | string
  started_at: string
  ended_at: string
  peak_confidence: number
  has_clip?: boolean
  clip_duration_ms?: number | null
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | string
  content: string
  created_at: string
}

export interface ToolInvocation {
  id: string
  name: string
  status: string
  summary: string
  committed?: boolean
  committed_resource?: { kind: string; id: string; title?: string | null; due_date?: string | null } | null
  proposed_event?: ParsedCalendarFields | null
}

export interface ChatSendResponse {
  user_message: ChatMessage
  assistant_message: ChatMessage
  tool_invocations?: ToolInvocation[]
  clarification_options?: string[] | null
}
