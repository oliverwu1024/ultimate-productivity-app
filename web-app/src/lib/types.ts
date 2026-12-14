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
  sessions_completed_today: number
  current_streak_days: number
  longest_streak_days: number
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

export interface CalendarEvent {
  id: string
  title: string
  start_time: string
  end_time: string
  category: EventCategory
  color: string
  is_done?: boolean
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
  priority: 'high' | 'medium' | 'low'
  is_recurring: boolean
  recurrence_rule: string | null
  color: string | null
  is_done: boolean | null
  reminder_minutes: number[] | null
}
