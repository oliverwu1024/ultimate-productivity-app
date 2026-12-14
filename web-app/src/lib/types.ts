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

export interface AdminStats {
  total_users: number
  signups_last_7d: number
  signups_last_30d: number
  signups_by_day: { date: string; count: number }[]
}
export type InstallSource = 'play' | 'apk' | 'other'
export interface AdminUserEntry {
  id: string
  email: string
  created_at: string
  is_admin: boolean
  is_pro: boolean
  email_verified: boolean
  last_seen_at: string | null
  last_client: 'android' | 'web' | null
  app_version: string | null
  install_source: InstallSource | null
  suspended: boolean
  events_30d: number
}
export interface AdminUserPage { users: AdminUserEntry[]; total: number; page: number; page_size: number }
export interface AdminDailyActivity {
  date: string
  sleep: number
  focus: number
  checklist: number
  calendar: number
  ai: number
  alarms: number
}
export type ActivityKind = 'sleep' | 'focus' | 'checklist_added' | 'checklist_done' | 'calendar' | 'ai' | 'alarm'
export interface AdminUserSummary {
  id: string
  email: string
  created_at: string
  is_admin: boolean
  is_pro: boolean
  email_verified: boolean
  timezone: string
  sleep_record_count: number
  session_count: number
  checklist_item_count: number
  calendar_event_count: number
  alarm_count: number
  ai_requests_total: number
  ai_input_tokens_total: number
  ai_output_tokens_total: number
  ai_estimated_cost_usd: number
  last_activity_at: string | null
  last_seen_at: string | null
  last_client: 'android' | 'web' | null
  app_version: string | null
  install_source: InstallSource | null
  device_model: string | null
  os_version: string | null
  suspended_at: string | null
  suspended_reason: string | null
  ai_daily_limit: number | null
  ai_default_limit: number
  ai_requests_today: number
  ai_requests_30d: number
  ai_estimated_cost_30d_usd: number
  daily_activity: AdminDailyActivity[]
  recent_activity: { kind: ActivityKind; at: string; n: number }[]
}
export interface AdminMetrics {
  user_counts: { total: number; verified: number; pro: number; admin: number; signups_24h: number; signups_7d: number; suspended: number }
  active_users: { dau: number; wau: number; mau: number }
  sleep_adoption_pct: number
  ai_requests_7d: number
  ai_estimated_cost_7d_usd: number
  top_ai_users_7d: { user_id: string; email: string; requests: number; estimated_cost_usd: number }[]
  installs_30d: { play: number; apk: number; other: number; unknown: number }
  versions_30d: { version: string | null; users: number }[]
}
