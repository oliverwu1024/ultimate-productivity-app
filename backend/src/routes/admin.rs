use axum::async_trait;
use axum::extract::{FromRequestParts, Path, Query, State};
use axum::http::request::Parts;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::config::AppState;
use crate::error::AppError;
use crate::middleware::auth::Claims;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/admin/stats", get(admin_stats))
        .route("/admin/users", get(admin_users))
        .route("/admin/users/:id/summary", get(admin_user_summary))
        .route("/admin/metrics", get(admin_metrics))
        // §9.8 — Debug endpoint to manually verify the FCM end-to-end path
        // before the daily anomaly scheduler is wired. Keep gated to admins.
        .route("/admin/test-push", post(admin_test_push))
        .route("/admin/users/:id/revoke-tokens", post(admin_revoke_tokens))
        .route("/admin/users/:id/disable-2fa", post(admin_disable_2fa))
        .route("/admin/users/:id/suspend", post(admin_suspend))
        .route("/admin/users/:id/unsuspend", post(admin_unsuspend))
        .route("/admin/users/:id/delete", post(admin_delete_user))
        .route("/admin/users/:id/ai-limit", post(admin_set_ai_limit))
        // §v2.16.2 — One-off diagnostic for the stuck sleep-audio upload bug.
        // Returns the queries we'd otherwise run via psql, given that the
        // production RDS is private-VPC. To be removed once the root cause
        // is identified.
        .route(
            "/admin/diagnostics/sleep-mismatch",
            get(admin_sleep_mismatch),
        )
        // §v2.16.16 — Cleanup for the duplicate sleep_records accumulated
        // before v2.16.14/v2.16.15 fixed the duplicate-spawning paths.
        // POST + body so we can pass dry_run cleanly; default is dry_run=true
        // so an accidental call returns a kill list instead of executing.
        .route("/admin/diagnostics/sleep-dedup", post(admin_sleep_dedup))
}

pub struct AdminUser {
    pub id: Uuid,
    pub ip: Option<String>,
}

#[async_trait]
impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let claims = Claims::from_request_parts(parts, state)
            .await
            .map_err(|(status, msg)| AppError::new(status, msg))?;
        let user_id = claims
            .sub
            .parse::<Uuid>()
            .map_err(|_| AppError::new(StatusCode::UNAUTHORIZED, "Invalid token"))?;
        let row: Option<(bool,)> = sqlx::query_as("SELECT is_admin FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_optional(&state.pool)
            .await?;
        match row {
            Some((true,)) => Ok(Self {
                id: user_id,
                ip: extract_client_ip(parts),
            }),
            Some(_) => Err(AppError::new(
                StatusCode::FORBIDDEN,
                "Admin access required",
            )),
            None => Err(AppError::new(StatusCode::UNAUTHORIZED, "User not found")),
        }
    }
}

fn extract_client_ip(parts: &Parts) -> Option<String> {
    parts
        .headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

async fn record_admin_action(
    pool: &PgPool,
    admin_id: Uuid,
    action: &str,
    target_user_id: Option<Uuid>,
    payload: Option<serde_json::Value>,
    ip: Option<&str>,
) {
    let result = sqlx::query(
        "INSERT INTO admin_audit_log (admin_id, action, target_user_id, payload, ip)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(admin_id)
    .bind(action)
    .bind(target_user_id)
    .bind(payload)
    .bind(ip)
    .execute(pool)
    .await;
    if let Err(e) = result {
        tracing::error!("admin audit log write failed: {}", e);
    }
}

#[derive(Debug, Serialize)]
pub struct SignupCount {
    pub date: NaiveDate,
    pub count: i64,
}

#[derive(Debug, Serialize)]
pub struct AdminStats {
    pub total_users: i64,
    pub signups_last_7d: i64,
    pub signups_last_30d: i64,
    pub signups_by_day: Vec<SignupCount>,
}

async fn admin_stats(
    State(state): State<AppState>,
    admin: AdminUser,
) -> Result<Json<AdminStats>, AppError> {
    record_admin_action(
        &state.pool,
        admin.id,
        "GET /admin/stats",
        None,
        None,
        admin.ip.as_deref(),
    )
    .await;

    let total: (i64,) = sqlx::query_as("SELECT COUNT(*)::BIGINT FROM users")
        .fetch_one(&state.pool)
        .await?;

    let last_7d: (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT FROM users WHERE created_at >= NOW() - INTERVAL '7 days'",
    )
    .fetch_one(&state.pool)
    .await?;

    let last_30d: (i64,) = sqlx::query_as(
        "SELECT COUNT(*)::BIGINT FROM users WHERE created_at >= NOW() - INTERVAL '30 days'",
    )
    .fetch_one(&state.pool)
    .await?;

    let signups: Vec<(NaiveDate, i64)> = sqlx::query_as(
        "SELECT day::DATE AS date, COALESCE(c.count, 0)::BIGINT AS count
         FROM generate_series(
                  (CURRENT_DATE - INTERVAL '89 days')::DATE,
                  CURRENT_DATE,
                  '1 day'::INTERVAL
              ) AS day
         LEFT JOIN (
            SELECT date_trunc('day', created_at)::DATE AS d, COUNT(*) AS count
            FROM users
            WHERE created_at >= CURRENT_DATE - INTERVAL '89 days'
            GROUP BY d
         ) c ON c.d = day::DATE
         ORDER BY day",
    )
    .fetch_all(&state.pool)
    .await?;

    let signups_by_day = signups
        .into_iter()
        .map(|(date, count)| SignupCount { date, count })
        .collect();

    Ok(Json(AdminStats {
        total_users: total.0,
        signups_last_7d: last_7d.0,
        signups_last_30d: last_30d.0,
        signups_by_day,
    }))
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct AdminUserEntry {
    pub id: Uuid,
    pub email: String,
    pub created_at: DateTime<Utc>,
    pub is_admin: bool,
    pub is_pro: bool,
    pub email_verified: bool,
    pub last_seen_at: Option<DateTime<Utc>>,
    /// 'android' | 'web' — client of the most recent authenticated request.
    pub last_client: Option<String>,
    pub app_version: Option<String>,
    /// 'play' | 'apk' | 'other'; None = Android build too old to report it.
    pub install_source: Option<String>,
    pub suspended: bool,
    /// Tracked events (sleep, focus, checklist added/done, calendar, AI
    /// requests, alarms)
    /// in the last 30 days.
    pub events_30d: i64,
}

#[derive(Debug, Serialize)]
pub struct AdminUserPage {
    pub users: Vec<AdminUserEntry>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Debug, Default, Deserialize)]
pub struct UserListParams {
    /// 1-based.
    pub page: Option<i64>,
    pub page_size: Option<i64>,
    /// Case-insensitive substring of the email.
    pub q: Option<String>,
    /// newest (default) | oldest | last_seen | active
    pub sort: Option<String>,
    /// android | web
    pub client: Option<String>,
    /// play | apk | other | unknown
    pub install: Option<String>,
    /// active | suspended
    pub status: Option<String>,
    /// Only users not seen for 30+ days (or never).
    pub inactive: Option<bool>,
}

const DEFAULT_PAGE_SIZE: i64 = 50;
const MAX_PAGE_SIZE: i64 = 100;

/// Escape `%`, `_` and `\` so a search for "a_b" doesn't act as a wildcard.
fn escape_like(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if matches!(c, '%' | '_' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

fn push_user_filters(qb: &mut sqlx::QueryBuilder<sqlx::Postgres>, p: &UserListParams) {
    qb.push(" WHERE TRUE");
    if let Some(q) = p.q.as_deref().map(str::trim).filter(|q| !q.is_empty()) {
        qb.push(" AND u.email ILIKE ")
            .push_bind(format!("%{}%", escape_like(&q.to_lowercase())));
    }
    if let Some(c @ ("android" | "web")) = p.client.as_deref() {
        qb.push(" AND u.last_client = ").push_bind(c.to_string());
    }
    match p.install.as_deref() {
        Some(i @ ("play" | "apk" | "other")) => {
            qb.push(" AND u.install_source = ").push_bind(i.to_string());
        }
        Some("unknown") => {
            qb.push(" AND u.install_source IS NULL");
        }
        _ => {}
    }
    match p.status.as_deref() {
        Some("active") => {
            qb.push(" AND u.suspended_at IS NULL");
        }
        Some("suspended") => {
            qb.push(" AND u.suspended_at IS NOT NULL");
        }
        _ => {}
    }
    if p.inactive == Some(true) {
        qb.push(" AND (u.last_seen_at IS NULL OR u.last_seen_at < NOW() - INTERVAL '30 days')");
    }
}

/// Per-user count of tracked events in the last 30 days, as a LATERAL
/// subquery on `u`. Each branch hits a `user_id`-leading index.
const EVENTS_30D_LATERAL: &str = "
    LEFT JOIN LATERAL (
        SELECT (
            (SELECT COUNT(*) FROM sleep_records s WHERE s.user_id = u.id AND s.actual_wake_time >= NOW() - INTERVAL '30 days')
          + (SELECT COUNT(*) FROM productivity_sessions p WHERE p.user_id = u.id AND p.started_at >= NOW() - INTERVAL '30 days')
          + (SELECT COUNT(*) FROM checklist_items c WHERE c.user_id = u.id AND c.created_at >= NOW() - INTERVAL '30 days')
          + (SELECT COUNT(*) FROM checklist_items c WHERE c.user_id = u.id AND c.completed_at >= NOW() - INTERVAL '30 days')
          + (SELECT COUNT(*) FROM checklist_completions cc JOIN checklist_items ci ON ci.id = cc.item_id
                WHERE ci.user_id = u.id AND cc.completed_at >= NOW() - INTERVAL '30 days')
          + (SELECT COUNT(*) FROM calendar_events e WHERE e.user_id = u.id AND e.created_at >= NOW() - INTERVAL '30 days')
          + (SELECT COALESCE(SUM(q.requests_used), 0) FROM ai_quota q WHERE q.user_id = u.id AND q.day >= CURRENT_DATE - 29)
          + (SELECT COUNT(*) FROM alarm_events a WHERE a.user_id = u.id AND a.fired_at >= NOW() - INTERVAL '30 days')
        )::BIGINT AS n
    ) act ON TRUE";

// ── §9.8 — Test push ─────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct TestPushRequest {
    pub title: String,
    pub body: String,
}

#[derive(Debug, Serialize)]
pub struct TestPushResponse {
    pub delivered: usize,
}

async fn admin_test_push(
    State(state): State<AppState>,
    admin: AdminUser,
    Json(input): Json<TestPushRequest>,
) -> Result<Json<TestPushResponse>, AppError> {
    let Some(fcm) = state.fcm.as_ref() else {
        return Err(AppError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "FCM not configured on this backend",
        ));
    };
    if input.title.trim().is_empty() || input.body.trim().is_empty() {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "title and body must not be empty",
        ));
    }
    record_admin_action(
        &state.pool,
        admin.id,
        "POST /admin/test-push",
        Some(admin.id),
        Some(serde_json::json!({ "title": input.title })),
        admin.ip.as_deref(),
    )
    .await;
    let delivered = fcm
        .send_to_user(
            &state.pool,
            admin.id,
            input.title.trim(),
            input.body.trim(),
            None,
        )
        .await?;
    Ok(Json(TestPushResponse { delivered }))
}

/// Emergency lockout recovery — force-disables a user's TOTP enrollment
/// and wipes their stored secret. Use case: user lost their authenticator
/// device and has no backup. Once cleared, they log in with just password
/// and can re-enroll via /auth/2fa/setup.
///
/// Audited the same way as revoke-tokens — there's no user-side action
/// here so the audit log is the only record this happened.
async fn admin_disable_2fa(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(target_id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    let result =
        sqlx::query("UPDATE users SET totp_enabled = false, totp_secret_b32 = NULL WHERE id = $1")
            .bind(target_id)
            .execute(&state.pool)
            .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::new(StatusCode::NOT_FOUND, "User not found"));
    }
    record_admin_action(
        &state.pool,
        admin.id,
        "POST /admin/users/:id/disable-2fa",
        Some(target_id),
        None,
        admin.ip.as_deref(),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// Force-revoke every session token for a target user. Increments their
/// token_version, which the auth middleware compares to the version baked
/// into each JWT — any pre-existing token immediately fails the next call.
/// Use cases: leaked credentials response, abusive-account isolation,
/// support tooling.
async fn admin_revoke_tokens(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(target_id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    let result = sqlx::query("UPDATE users SET token_version = token_version + 1 WHERE id = $1")
        .bind(target_id)
        .execute(&state.pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::new(StatusCode::NOT_FOUND, "User not found"));
    }
    record_admin_action(
        &state.pool,
        admin.id,
        "POST /admin/users/:id/revoke-tokens",
        Some(target_id),
        None,
        admin.ip.as_deref(),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

// ── Per-user activity summary ──────────────────────────────────────────

#[derive(Debug, Serialize)]
pub struct AdminUserSummary {
    pub id: Uuid,
    pub email: String,
    pub created_at: DateTime<Utc>,
    pub is_admin: bool,
    pub is_pro: bool,
    pub email_verified: bool,
    pub timezone: String,
    pub sleep_record_count: i64,
    pub session_count: i64,
    pub checklist_item_count: i64,
    pub calendar_event_count: i64,
    pub alarm_count: i64,
    pub ai_requests_total: i64,
    pub ai_input_tokens_total: i64,
    pub ai_output_tokens_total: i64,
    /// Estimated $ spent on Bedrock for this user. Uses Sonnet 4.6 rates as
    /// the upper bound (we don't store which model each call hit), so this
    /// reads as a conservative ceiling — actual spend is usually lower.
    pub ai_estimated_cost_usd: f64,
    /// Latest timestamp across activity tables. None = signed up but never
    /// did anything tracked.
    pub last_activity_at: Option<DateTime<Utc>>,
    pub last_seen_at: Option<DateTime<Utc>>,
    pub last_client: Option<String>,
    pub app_version: Option<String>,
    pub install_source: Option<String>,
    pub device_model: Option<String>,
    pub os_version: Option<String>,
    pub suspended_at: Option<DateTime<Utc>>,
    pub suspended_reason: Option<String>,
    /// Admin-set daily AI request limit; None = tier default.
    pub ai_daily_limit: Option<i32>,
    /// The tier default (free / Pro) the override replaces.
    pub ai_default_limit: i32,
    /// AI requests today (UTC day, the same day the limit counts).
    pub ai_requests_today: i64,
    pub ai_requests_30d: i64,
    pub ai_estimated_cost_30d_usd: f64,
    /// Last 30 days, oldest first, bucketed by the user's own timezone.
    pub daily_activity: Vec<DailyActivity>,
    /// Newest first. Kind + time only — never the content of anything.
    pub recent_activity: Vec<ActivityEvent>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct DailyActivity {
    pub date: NaiveDate,
    pub sleep: i64,
    pub focus: i64,
    pub checklist: i64,
    pub calendar: i64,
    /// AI requests (every feature: Coach, insights, quick-add parse, ...).
    pub ai: i64,
    pub alarms: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ActivityEvent {
    /// sleep | focus | checklist_added | checklist_done | calendar | ai | alarm
    pub kind: String,
    pub at: DateTime<Utc>,
    /// How many: 1 for everything except `ai`, which is one row per day
    /// carrying that day's request count (at the time of the last request).
    pub n: i64,
}

const RECENT_ACTIVITY_LIMIT: i64 = 25;

/// Every tracked event for `$1` as (kind, ts, n), with `{since}` substituted
/// into each branch's time filter. Event time per kind: sleep = wake time,
/// focus = start, checklist_added = created, checklist_done = completed (incl.
/// recurring completions), calendar = created, alarm = fired, ai = the last
/// request of each day with n = that day's request count (AI usage is only
/// stored per day, and it covers every AI feature, not just Coach chat).
fn activity_union(since: &str, per_branch_limit: Option<i64>) -> String {
    let tail = per_branch_limit
        .map(|n| format!(" ORDER BY 2 DESC LIMIT {n}"))
        .unwrap_or_default();
    let branches = [
        "SELECT 'sleep' AS kind, actual_wake_time AS ts, 1::BIGINT AS n FROM sleep_records WHERE user_id = $1 AND actual_wake_time >= {since}",
        "SELECT 'focus', started_at, 1 FROM productivity_sessions WHERE user_id = $1 AND started_at >= {since}",
        "SELECT 'checklist_added', created_at, 1 FROM checklist_items WHERE user_id = $1 AND created_at >= {since}",
        "SELECT 'checklist_done', completed_at, 1 FROM checklist_items WHERE user_id = $1 AND completed_at >= {since}",
        "SELECT 'checklist_done', cc.completed_at, 1 FROM checklist_completions cc JOIN checklist_items ci ON ci.id = cc.item_id WHERE ci.user_id = $1 AND cc.completed_at >= {since}",
        "SELECT 'calendar', created_at, 1 FROM calendar_events WHERE user_id = $1 AND created_at >= {since}",
        "SELECT 'ai', updated_at, requests_used::BIGINT FROM ai_quota WHERE user_id = $1 AND requests_used > 0 AND updated_at >= {since}",
        "SELECT 'alarm', fired_at, 1 FROM alarm_events WHERE user_id = $1 AND fired_at >= {since}",
    ];
    branches
        .iter()
        .map(|b| format!("({}{})", b.replace("{since}", since), tail))
        .collect::<Vec<_>>()
        .join(" UNION ALL ")
}

async fn admin_user_summary(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(target_id): Path<Uuid>,
) -> Result<Json<AdminUserSummary>, AppError> {
    record_admin_action(
        &state.pool,
        admin.id,
        "GET /admin/users/:id/summary",
        Some(target_id),
        None,
        admin.ip.as_deref(),
    )
    .await;

    #[allow(clippy::type_complexity)]
    let user: Option<(String, DateTime<Utc>, bool, bool, bool, String, Option<i32>)> =
        sqlx::query_as(
            "SELECT email, created_at, is_admin, is_pro, email_verified, timezone, ai_daily_limit
         FROM users WHERE id = $1",
        )
        .bind(target_id)
        .fetch_optional(&state.pool)
        .await?;
    let (email, created_at, is_admin, is_pro, email_verified, timezone, ai_daily_limit) =
        user.ok_or_else(|| AppError::new(StatusCode::NOT_FOUND, "User not found"))?;

    // Same UTC day the quota check counts against.
    let ai_recent: (i64, i64, i64, i64, i64, i64) = sqlx::query_as(
        "SELECT
            COALESCE(SUM(requests_used) FILTER (WHERE day = $2), 0)::BIGINT,
            COALESCE(SUM(requests_used), 0)::BIGINT,
            COALESCE(SUM(input_tokens_used), 0)::BIGINT,
            COALESCE(SUM(output_tokens_used), 0)::BIGINT,
            COALESCE(SUM(cache_read_tokens), 0)::BIGINT,
            COALESCE(SUM(cache_write_tokens), 0)::BIGINT
         FROM ai_quota WHERE user_id = $1 AND day >= $2 - 29",
    )
    .bind(target_id)
    .bind(Utc::now().date_naive())
    .fetch_one(&state.pool)
    .await?;

    #[allow(clippy::type_complexity)]
    let client: (
        Option<DateTime<Utc>>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<DateTime<Utc>>,
        Option<String>,
    ) = sqlx::query_as(
        "SELECT last_seen_at, last_client, app_version, install_source, device_model,
                os_version, suspended_at, suspended_reason
           FROM users WHERE id = $1",
    )
    .bind(target_id)
    .fetch_one(&state.pool)
    .await?;

    // Validated through chrono-tz so a junk stored string can't make
    // Postgres error on AT TIME ZONE; unknown zones fall back to UTC.
    let tz_name = crate::tz::parse_tz(&timezone).name().to_string();
    let daily_sql = format!(
        "WITH ev AS ({union}),
              days AS (
                SELECT generate_series(
                    (NOW() AT TIME ZONE $2)::DATE - 29,
                    (NOW() AT TIME ZONE $2)::DATE,
                    '1 day'::INTERVAL
                )::DATE AS date
              )
         SELECT d.date,
                COALESCE(SUM(ev.n) FILTER (WHERE ev.kind = 'sleep'), 0)::BIGINT    AS sleep,
                COALESCE(SUM(ev.n) FILTER (WHERE ev.kind = 'focus'), 0)::BIGINT    AS focus,
                COALESCE(SUM(ev.n) FILTER (WHERE ev.kind IN ('checklist_added', 'checklist_done')), 0)::BIGINT AS checklist,
                COALESCE(SUM(ev.n) FILTER (WHERE ev.kind = 'calendar'), 0)::BIGINT AS calendar,
                COALESCE(SUM(ev.n) FILTER (WHERE ev.kind = 'ai'), 0)::BIGINT       AS ai,
                COALESCE(SUM(ev.n) FILTER (WHERE ev.kind = 'alarm'), 0)::BIGINT    AS alarms
           FROM days d
           LEFT JOIN ev ON (ev.ts AT TIME ZONE $2)::DATE = d.date
          GROUP BY d.date
          ORDER BY d.date",
        union = activity_union("NOW() - INTERVAL '31 days'", None),
    );
    // Both SQL strings are assembled only from compile-time constants
    // (activity_union + RECENT_ACTIVITY_LIMIT); user input goes through binds.
    let daily_activity: Vec<DailyActivity> = sqlx::query_as(sqlx::AssertSqlSafe(daily_sql))
        .bind(target_id)
        .bind(&tz_name)
        .fetch_all(&state.pool)
        .await?;

    let recent_sql = format!(
        "SELECT kind, ts AS at, n FROM ({union}) ev ORDER BY ts DESC LIMIT {RECENT_ACTIVITY_LIMIT}",
        union = activity_union("'-infinity'::TIMESTAMPTZ", Some(RECENT_ACTIVITY_LIMIT)),
    );
    let recent_activity: Vec<ActivityEvent> = sqlx::query_as(sqlx::AssertSqlSafe(recent_sql))
        .bind(target_id)
        .fetch_all(&state.pool)
        .await?;

    let counts: (i64, i64, i64, i64, i64) = sqlx::query_as(
        "SELECT
            (SELECT COUNT(*)::BIGINT FROM sleep_records         WHERE user_id = $1),
            (SELECT COUNT(*)::BIGINT FROM productivity_sessions WHERE user_id = $1),
            (SELECT COUNT(*)::BIGINT FROM checklist_items       WHERE user_id = $1),
            (SELECT COUNT(*)::BIGINT FROM calendar_events       WHERE user_id = $1),
            (SELECT COUNT(*)::BIGINT FROM alarms                WHERE user_id = $1)",
    )
    .bind(target_id)
    .fetch_one(&state.pool)
    .await?;

    let ai: Option<(i64, i64, i64, i64, i64)> = sqlx::query_as(
        "SELECT
            COALESCE(SUM(requests_used)::BIGINT, 0),
            COALESCE(SUM(input_tokens_used)::BIGINT, 0),
            COALESCE(SUM(output_tokens_used)::BIGINT, 0),
            COALESCE(SUM(cache_read_tokens)::BIGINT, 0),
            COALESCE(SUM(cache_write_tokens)::BIGINT, 0)
         FROM ai_quota WHERE user_id = $1",
    )
    .bind(target_id)
    .fetch_optional(&state.pool)
    .await?;
    let (req, inp, out, cache_read, cache_write) = ai.unwrap_or((0, 0, 0, 0, 0));

    let last_activity: Option<(Option<DateTime<Utc>>,)> = sqlx::query_as(
        "SELECT MAX(ts) FROM (
            SELECT MAX(created_at)    AS ts FROM sleep_records         WHERE user_id = $1
            UNION ALL
            SELECT MAX(started_at)    AS ts FROM productivity_sessions WHERE user_id = $1
            UNION ALL
            SELECT MAX(created_at)    AS ts FROM checklist_items       WHERE user_id = $1
            UNION ALL
            SELECT MAX(created_at)    AS ts FROM calendar_events       WHERE user_id = $1
            UNION ALL
            SELECT MAX(updated_at)    AS ts FROM ai_quota              WHERE user_id = $1
        ) AS t",
    )
    .bind(target_id)
    .fetch_optional(&state.pool)
    .await?;
    let last_activity_at = last_activity.and_then(|(ts,)| ts);

    Ok(Json(AdminUserSummary {
        id: target_id,
        email,
        created_at,
        is_admin,
        is_pro,
        email_verified,
        timezone,
        sleep_record_count: counts.0,
        session_count: counts.1,
        checklist_item_count: counts.2,
        calendar_event_count: counts.3,
        alarm_count: counts.4,
        ai_requests_total: req,
        ai_input_tokens_total: inp,
        ai_output_tokens_total: out,
        ai_estimated_cost_usd: estimate_bedrock_cost(inp, out, cache_read, cache_write),
        last_activity_at,
        last_seen_at: client.0,
        last_client: client.1,
        app_version: client.2,
        install_source: client.3,
        device_model: client.4,
        os_version: client.5,
        suspended_at: client.6,
        suspended_reason: client.7,
        ai_daily_limit,
        ai_default_limit: state.ai.tier_cap(is_pro),
        ai_requests_today: ai_recent.0,
        ai_requests_30d: ai_recent.1,
        ai_estimated_cost_30d_usd: estimate_bedrock_cost(
            ai_recent.2,
            ai_recent.3,
            ai_recent.4,
            ai_recent.5,
        ),
        daily_activity,
        recent_activity,
    }))
}

// ── Global metrics ─────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
pub struct AdminMetrics {
    pub user_counts: UserCounts,
    pub active_users: ActiveUsers,
    pub sleep_adoption_pct: f64,
    pub ai_requests_7d: i64,
    pub ai_estimated_cost_7d_usd: f64,
    pub top_ai_users_7d: Vec<TopAiUser>,
    /// Android users seen in the last 30 days, by install source.
    pub installs_30d: InstallBreakdown,
    /// Android users seen in the last 30 days, by app version (top 10).
    pub versions_30d: Vec<VersionCount>,
}

#[derive(Debug, Serialize)]
pub struct InstallBreakdown {
    pub play: i64,
    pub apk: i64,
    pub other: i64,
    /// Build too old to report its install source.
    pub unknown: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct VersionCount {
    /// None = build too old to report its version.
    pub version: Option<String>,
    pub users: i64,
}

#[derive(Debug, Serialize)]
pub struct UserCounts {
    pub total: i64,
    pub verified: i64,
    pub pro: i64,
    pub admin: i64,
    pub signups_24h: i64,
    pub signups_7d: i64,
    pub suspended: i64,
}

#[derive(Debug, Serialize)]
pub struct ActiveUsers {
    pub dau: i64,
    pub wau: i64,
    pub mau: i64,
}

#[derive(Debug, Serialize)]
pub struct TopAiUser {
    pub user_id: Uuid,
    pub email: String,
    pub requests: i64,
    pub estimated_cost_usd: f64,
}

async fn admin_metrics(
    State(state): State<AppState>,
    admin: AdminUser,
) -> Result<Json<AdminMetrics>, AppError> {
    record_admin_action(
        &state.pool,
        admin.id,
        "GET /admin/metrics",
        None,
        None,
        admin.ip.as_deref(),
    )
    .await;

    let user_counts: (i64, i64, i64, i64, i64, i64, i64) = sqlx::query_as(
        "SELECT
            COUNT(*)::BIGINT,
            COUNT(*) FILTER (WHERE suspended_at IS NOT NULL)::BIGINT,
            COUNT(*) FILTER (WHERE email_verified)::BIGINT,
            COUNT(*) FILTER (WHERE is_pro)::BIGINT,
            COUNT(*) FILTER (WHERE is_admin)::BIGINT,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '24 hours')::BIGINT,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::BIGINT
         FROM users",
    )
    .fetch_one(&state.pool)
    .await?;

    // Active user = at least one row in any activity table within the window.
    // ai_quota is included because some users use Coach without any other
    // tracked surface; sleep_records is the most common single signal.
    let active: (i64, i64, i64) = sqlx::query_as(
        "WITH activity AS (
            SELECT user_id, created_at::TIMESTAMPTZ AS ts FROM sleep_records
            UNION ALL SELECT user_id, started_at FROM productivity_sessions
            UNION ALL SELECT user_id, created_at FROM checklist_items
            UNION ALL SELECT user_id, created_at FROM calendar_events
            UNION ALL SELECT user_id, updated_at FROM ai_quota
         )
         SELECT
            COUNT(DISTINCT user_id) FILTER (WHERE ts >= NOW() - INTERVAL '1 day')::BIGINT,
            COUNT(DISTINCT user_id) FILTER (WHERE ts >= NOW() - INTERVAL '7 days')::BIGINT,
            COUNT(DISTINCT user_id) FILTER (WHERE ts >= NOW() - INTERVAL '30 days')::BIGINT
         FROM activity",
    )
    .fetch_one(&state.pool)
    .await?;

    let sleep_adoption: (f64,) = sqlx::query_as(
        "SELECT CASE WHEN COUNT(u.id) = 0 THEN 0.0
                     ELSE COUNT(DISTINCT s.user_id)::FLOAT / COUNT(u.id)::FLOAT * 100.0
                END
         FROM users u
         LEFT JOIN sleep_records s ON s.user_id = u.id",
    )
    .fetch_one(&state.pool)
    .await?;

    let ai_7d: (i64, i64, i64, i64, i64) = sqlx::query_as(
        "SELECT
            COALESCE(SUM(requests_used)::BIGINT, 0),
            COALESCE(SUM(input_tokens_used)::BIGINT, 0),
            COALESCE(SUM(output_tokens_used)::BIGINT, 0),
            COALESCE(SUM(cache_read_tokens)::BIGINT, 0),
            COALESCE(SUM(cache_write_tokens)::BIGINT, 0)
         FROM ai_quota WHERE day >= CURRENT_DATE - INTERVAL '7 days'",
    )
    .fetch_one(&state.pool)
    .await?;
    let ai_cost_7d = estimate_bedrock_cost(ai_7d.1, ai_7d.2, ai_7d.3, ai_7d.4);

    let top: Vec<(Uuid, String, i64, i64, i64, i64, i64)> = sqlx::query_as(
        "SELECT u.id, u.email,
                COALESCE(SUM(q.requests_used)::BIGINT, 0),
                COALESCE(SUM(q.input_tokens_used)::BIGINT, 0),
                COALESCE(SUM(q.output_tokens_used)::BIGINT, 0),
                COALESCE(SUM(q.cache_read_tokens)::BIGINT, 0),
                COALESCE(SUM(q.cache_write_tokens)::BIGINT, 0)
         FROM users u
         JOIN ai_quota q ON q.user_id = u.id
         WHERE q.day >= CURRENT_DATE - INTERVAL '7 days'
         GROUP BY u.id, u.email
         ORDER BY 3 DESC
         LIMIT 10",
    )
    .fetch_all(&state.pool)
    .await?;
    let top_ai_users_7d = top
        .into_iter()
        .map(|(uid, em, req, inp, out, cr, cw)| TopAiUser {
            user_id: uid,
            email: em,
            requests: req,
            estimated_cost_usd: estimate_bedrock_cost(inp, out, cr, cw),
        })
        .collect();

    let installs: (i64, i64, i64, i64) = sqlx::query_as(
        "SELECT
            COUNT(*) FILTER (WHERE install_source = 'play')::BIGINT,
            COUNT(*) FILTER (WHERE install_source = 'apk')::BIGINT,
            COUNT(*) FILTER (WHERE install_source = 'other')::BIGINT,
            COUNT(*) FILTER (WHERE install_source IS NULL)::BIGINT
         FROM users
         WHERE last_client = 'android' AND last_seen_at >= NOW() - INTERVAL '30 days'",
    )
    .fetch_one(&state.pool)
    .await?;
    let versions_30d: Vec<VersionCount> = sqlx::query_as(
        "SELECT app_version AS version, COUNT(*)::BIGINT AS users
         FROM users
         WHERE last_client = 'android' AND last_seen_at >= NOW() - INTERVAL '30 days'
         GROUP BY app_version
         ORDER BY users DESC, app_version DESC NULLS LAST
         LIMIT 10",
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(AdminMetrics {
        user_counts: UserCounts {
            total: user_counts.0,
            suspended: user_counts.1,
            verified: user_counts.2,
            pro: user_counts.3,
            admin: user_counts.4,
            signups_24h: user_counts.5,
            signups_7d: user_counts.6,
        },
        active_users: ActiveUsers {
            dau: active.0,
            wau: active.1,
            mau: active.2,
        },
        sleep_adoption_pct: sleep_adoption.0,
        ai_requests_7d: ai_7d.0,
        ai_estimated_cost_7d_usd: ai_cost_7d,
        top_ai_users_7d,
        installs_30d: InstallBreakdown {
            play: installs.0,
            apk: installs.1,
            other: installs.2,
            unknown: installs.3,
        },
        versions_30d,
    }))
}

/// Sonnet 4.6 ap-southeast pricing (USD per 1M tokens). We don't store which
/// model each call hit, so this reads as a conservative upper bound — Haiku
/// calls are much cheaper. Update if Bedrock pricing changes.
fn estimate_bedrock_cost(input: i64, output: i64, cache_read: i64, cache_write: i64) -> f64 {
    const INPUT_PER_MTOK: f64 = 3.0;
    const OUTPUT_PER_MTOK: f64 = 15.0;
    const CACHE_READ_PER_MTOK: f64 = 0.30;
    const CACHE_WRITE_PER_MTOK: f64 = 3.75;
    let per_token = |n: i64, rate: f64| (n as f64) * rate / 1_000_000.0;
    per_token(input, INPUT_PER_MTOK)
        + per_token(output, OUTPUT_PER_MTOK)
        + per_token(cache_read, CACHE_READ_PER_MTOK)
        + per_token(cache_write, CACHE_WRITE_PER_MTOK)
}

async fn admin_users(
    State(state): State<AppState>,
    admin: AdminUser,
    Query(params): Query<UserListParams>,
) -> Result<Json<AdminUserPage>, AppError> {
    record_admin_action(
        &state.pool,
        admin.id,
        "GET /admin/users",
        None,
        None,
        admin.ip.as_deref(),
    )
    .await;

    let page_size = params
        .page_size
        .unwrap_or(DEFAULT_PAGE_SIZE)
        .clamp(1, MAX_PAGE_SIZE);
    let page = params.page.unwrap_or(1).max(1);

    let mut count_qb = sqlx::QueryBuilder::new("SELECT COUNT(*)::BIGINT FROM users u");
    push_user_filters(&mut count_qb, &params);
    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.pool).await?;

    let mut qb = sqlx::QueryBuilder::new(
        "SELECT u.id, u.email, u.created_at, u.is_admin, u.is_pro, u.email_verified,
                u.last_seen_at, u.last_client, u.app_version, u.install_source,
                (u.suspended_at IS NOT NULL) AS suspended,
                act.n AS events_30d
           FROM users u",
    );
    qb.push(EVENTS_30D_LATERAL);
    push_user_filters(&mut qb, &params);
    qb.push(match params.sort.as_deref() {
        Some("oldest") => " ORDER BY u.created_at ASC, u.id",
        Some("last_seen") => " ORDER BY u.last_seen_at DESC NULLS LAST, u.id",
        Some("active") => " ORDER BY act.n DESC, u.last_seen_at DESC NULLS LAST, u.id",
        _ => " ORDER BY u.created_at DESC, u.id",
    });
    qb.push(" LIMIT ")
        .push_bind(page_size)
        .push(" OFFSET ")
        .push_bind((page - 1) * page_size);
    let users: Vec<AdminUserEntry> = qb.build_query_as().fetch_all(&state.pool).await?;

    Ok(Json(AdminUserPage {
        users,
        total,
        page,
        page_size,
    }))
}

// ── Suspend / unsuspend / delete ───────────────────────────────────────

/// Admin accounts (including the caller) can't be suspended or deleted from
/// the dashboard — demote first via SQL if that's ever truly needed.
async fn ensure_targetable(
    pool: &PgPool,
    admin: &AdminUser,
    target_id: Uuid,
) -> Result<String, AppError> {
    if target_id == admin.id {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "You can't do this to your own account",
        ));
    }
    let row: Option<(String, bool)> =
        sqlx::query_as("SELECT email, is_admin FROM users WHERE id = $1")
            .bind(target_id)
            .fetch_optional(pool)
            .await?;
    match row {
        None => Err(AppError::new(StatusCode::NOT_FOUND, "User not found")),
        Some((_, true)) => Err(AppError::new(
            StatusCode::FORBIDDEN,
            "Admin accounts can't be changed here",
        )),
        Some((email, false)) => Ok(email),
    }
}

#[derive(Debug, Default, Deserialize)]
pub struct SuspendRequest {
    pub reason: Option<String>,
}

/// Block the account: every authenticated route and login answer 403, and
/// bumping token_version drops existing sessions right away. Push tokens are
/// removed so scheduled notifications stop too; the app re-registers its
/// token on the next login after an unsuspend.
async fn admin_suspend(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(target_id): Path<Uuid>,
    body: Option<Json<SuspendRequest>>,
) -> Result<StatusCode, AppError> {
    ensure_targetable(&state.pool, &admin, target_id).await?;
    let reason = body
        .and_then(|Json(b)| b.reason)
        .map(|r| r.trim().chars().take(500).collect::<String>())
        .filter(|r| !r.is_empty());
    let mut tx = state.pool.begin().await?;
    sqlx::query(
        "UPDATE users
            SET suspended_at = COALESCE(suspended_at, NOW()),
                suspended_reason = $2,
                token_version = token_version + 1
          WHERE id = $1",
    )
    .bind(target_id)
    .bind(&reason)
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM device_tokens WHERE user_id = $1")
        .bind(target_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    record_admin_action(
        &state.pool,
        admin.id,
        "POST /admin/users/:id/suspend",
        Some(target_id),
        reason.as_ref().map(|r| serde_json::json!({ "reason": r })),
        admin.ip.as_deref(),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

async fn admin_unsuspend(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(target_id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    ensure_targetable(&state.pool, &admin, target_id).await?;
    sqlx::query("UPDATE users SET suspended_at = NULL, suspended_reason = NULL WHERE id = $1")
        .bind(target_id)
        .execute(&state.pool)
        .await?;
    record_admin_action(
        &state.pool,
        admin.id,
        "POST /admin/users/:id/unsuspend",
        Some(target_id),
        None,
        admin.ip.as_deref(),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// Upper bound for an admin-set limit — above the Pro default, so a typo
/// can't hand out unlimited AI.
const MAX_AI_DAILY_LIMIT: i32 = 1000;

#[derive(Debug, Deserialize)]
pub struct AiLimitRequest {
    /// Requests per day; null = back to the tier default.
    pub limit: Option<i32>,
}

/// Override (or clear) one user's daily AI request limit. Works on any
/// account, including admins — it only lowers or raises a cost cap.
async fn admin_set_ai_limit(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(target_id): Path<Uuid>,
    Json(input): Json<AiLimitRequest>,
) -> Result<StatusCode, AppError> {
    if let Some(n) = input.limit {
        if !(0..=MAX_AI_DAILY_LIMIT).contains(&n) {
            return Err(AppError::new(
                StatusCode::BAD_REQUEST,
                format!("Limit must be between 0 and {MAX_AI_DAILY_LIMIT}"),
            ));
        }
    }
    let result = sqlx::query("UPDATE users SET ai_daily_limit = $2 WHERE id = $1")
        .bind(target_id)
        .bind(input.limit)
        .execute(&state.pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::new(StatusCode::NOT_FOUND, "User not found"));
    }
    record_admin_action(
        &state.pool,
        admin.id,
        "POST /admin/users/:id/ai-limit",
        Some(target_id),
        Some(serde_json::json!({ "limit": input.limit })),
        admin.ip.as_deref(),
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct DeleteUserRequest {
    /// Must equal the target's email — a typed confirmation so a mis-click
    /// on the wrong row can't delete anyone.
    pub confirm_email: String,
}

/// Permanently delete an account and all its data, including sleep-audio
/// clips in S3 — the same path as the user deleting their own account.
async fn admin_delete_user(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(target_id): Path<Uuid>,
    Json(input): Json<DeleteUserRequest>,
) -> Result<StatusCode, AppError> {
    let email = ensure_targetable(&state.pool, &admin, target_id).await?;
    if input.confirm_email.trim().to_lowercase() != email.to_lowercase() {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "Typed email doesn't match this account",
        ));
    }
    // Logged before the delete: target_user_id is ON DELETE SET NULL, so the
    // id is also kept in the payload for the record.
    record_admin_action(
        &state.pool,
        admin.id,
        "POST /admin/users/:id/delete",
        Some(target_id),
        Some(serde_json::json!({ "deleted_user_id": target_id })),
        admin.ip.as_deref(),
    )
    .await;
    if !crate::routes::auth::delete_user_and_clips(&state, target_id).await? {
        return Err(AppError::new(StatusCode::NOT_FOUND, "User not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

// §v2.16.2 — Stuck sleep-audio upload diagnostic.
// Production RDS is private-VPC so direct psql isn't possible; this is the
// admin-only equivalent for investigating the 403-loop bug where the worker's
// self-heal creates new sleep_records that immediately can't be found by
// owns_sleep_record. Returns:
//   - The target user's row (id, email)
//   - Last 20 sleep_records for that user (id, user_id, bedtime date, created_at)
//   - Lookup of the 5 logged-403 UUIDs (any user, to see if they exist at all)
//   - Count of sleep_records created in the last hour (worker churn check)
#[derive(Debug, serde::Deserialize)]
pub struct SleepMismatchQuery {
    pub user_email: String,
}

#[derive(Debug, Serialize)]
pub struct SleepMismatchReport {
    pub target_user: Option<TargetUser>,
    pub recent_sleep_records: Vec<SleepRecordRow>,
    pub logged_403_uuids: Vec<SleepRecordRow>,
    pub records_created_last_hour: i64,
    pub total_records_for_user: i64,
}

#[derive(Debug, Serialize)]
pub struct TargetUser {
    pub id: Uuid,
    pub email: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
pub struct SleepRecordRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub bedtime_date: NaiveDate,
    pub quality_rating: i16,
    pub created_at: DateTime<Utc>,
}

async fn admin_sleep_mismatch(
    State(state): State<AppState>,
    admin: AdminUser,
    axum::extract::Query(q): axum::extract::Query<SleepMismatchQuery>,
) -> Result<Json<SleepMismatchReport>, AppError> {
    record_admin_action(
        &state.pool,
        admin.id,
        "diagnostics.sleep_mismatch",
        None,
        Some(serde_json::json!({ "user_email": q.user_email })),
        admin.ip.as_deref(),
    )
    .await;

    let target_user: Option<(Uuid, String, DateTime<Utc>)> =
        sqlx::query_as("SELECT id, email, created_at FROM users WHERE email = $1")
            .bind(&q.user_email)
            .fetch_optional(&state.pool)
            .await?;

    let target = target_user.map(|(id, email, created_at)| TargetUser {
        id,
        email,
        created_at,
    });

    let recent: Vec<(Uuid, Uuid, DateTime<Utc>, i16, DateTime<Utc>)> = if let Some(t) = &target {
        sqlx::query_as(
            "SELECT id, user_id, actual_bedtime, quality_rating, created_at
             FROM sleep_records WHERE user_id = $1
             ORDER BY created_at DESC LIMIT 20",
        )
        .bind(t.id)
        .fetch_all(&state.pool)
        .await?
    } else {
        Vec::new()
    };

    let recent_rows = recent
        .into_iter()
        .map(
            |(id, user_id, actual_bedtime, quality_rating, created_at)| SleepRecordRow {
                id,
                user_id,
                bedtime_date: actual_bedtime.date_naive(),
                quality_rating,
                created_at,
            },
        )
        .collect();

    let logged_403_ids: Vec<Uuid> = vec![
        "635fb35b-bc14-44fa-b62f-570ead351620",
        "d739db8e-ca8a-4ce0-a46a-be967c0990d2",
        "492dc23b-3848-4c17-919f-05136299bc3e",
        "207384b6-1f6a-4642-be1d-ec54854747ca",
        "1747fc71-5161-41ac-b40b-92d121928ea4",
    ]
    .into_iter()
    .filter_map(|s| s.parse().ok())
    .collect();

    let logged: Vec<(Uuid, Uuid, DateTime<Utc>, i16, DateTime<Utc>)> = sqlx::query_as(
        "SELECT id, user_id, actual_bedtime, quality_rating, created_at
         FROM sleep_records WHERE id = ANY($1)",
    )
    .bind(&logged_403_ids)
    .fetch_all(&state.pool)
    .await?;

    let logged_rows = logged
        .into_iter()
        .map(
            |(id, user_id, actual_bedtime, quality_rating, created_at)| SleepRecordRow {
                id,
                user_id,
                bedtime_date: actual_bedtime.date_naive(),
                quality_rating,
                created_at,
            },
        )
        .collect();

    let records_created_last_hour: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM sleep_records WHERE created_at > NOW() - INTERVAL '1 hour'",
    )
    .fetch_one(&state.pool)
    .await?;

    let total_for_user: (i64,) = if let Some(t) = &target {
        sqlx::query_as("SELECT COUNT(*) FROM sleep_records WHERE user_id = $1")
            .bind(t.id)
            .fetch_one(&state.pool)
            .await?
    } else {
        (0,)
    };

    Ok(Json(SleepMismatchReport {
        target_user: target,
        recent_sleep_records: recent_rows,
        logged_403_uuids: logged_rows,
        records_created_last_hour: records_created_last_hour.0,
        total_records_for_user: total_for_user.0,
    }))
}

// §v2.16.16 — Cleanup for duplicate sleep_records accumulated before the
// v2.16.14 (self-heal removed + mutex) and v2.16.15 (POST idempotency)
// fixes landed. Duplicates manifest as ≥2 rows for the same user with
// identical (actual_bedtime, actual_wake_time) — the by-product of
// non-idempotent retries from the now-removed self-heal loop.
//
// Strategy per duplicate group:
//   1. Pick a winner — the row that holds the most data:
//      most audio_events → most phone_pickups → earliest created_at.
//      Earliest created_at wins ties because that's the original POST
//      from the user; the duplicate is whatever the retry spawned.
//   2. Relink audio_events + phone_pickups from losers to winner (so
//      the user doesn't lose recorded snore/cough/pickup data that
//      happened to land on the wrong UUID).
//   3. DELETE losers; publish SleepDeleted SSE so live clients drop
//      them too.
//   4. tracing::info!(target: "sleep-audit", caller: "admin/sleep-dedup", …)
//      per deleted row.
//
// `dry_run=true` (the default) returns the kill list without executing.

#[derive(Debug, Deserialize)]
pub struct SleepDedupRequest {
    pub user_email: String,
    #[serde(default = "default_dry_run")]
    pub dry_run: bool,
}

fn default_dry_run() -> bool {
    true
}

#[derive(Debug, Serialize)]
pub struct SleepDedupRecordSnapshot {
    pub id: Uuid,
    pub created_at: DateTime<Utc>,
    pub audio_events: i64,
    pub phone_pickups: i64,
}

#[derive(Debug, Serialize)]
pub struct SleepDedupGroup {
    pub actual_bedtime: DateTime<Utc>,
    pub actual_wake_time: DateTime<Utc>,
    pub winner: SleepDedupRecordSnapshot,
    pub losers: Vec<SleepDedupRecordSnapshot>,
}

#[derive(Debug, Serialize)]
pub struct SleepDedupTotals {
    pub duplicate_groups: usize,
    pub rows_to_delete: usize,
    pub audio_events_to_relink: i64,
    pub phone_pickups_to_relink: i64,
}

#[derive(Debug, Serialize)]
pub struct SleepDedupReport {
    pub dry_run: bool,
    pub target_user: Option<TargetUser>,
    pub groups: Vec<SleepDedupGroup>,
    pub totals: SleepDedupTotals,
}

async fn admin_sleep_dedup(
    State(state): State<AppState>,
    admin: AdminUser,
    Json(req): Json<SleepDedupRequest>,
) -> Result<Json<SleepDedupReport>, AppError> {
    record_admin_action(
        &state.pool,
        admin.id,
        "diagnostics.sleep_dedup",
        None,
        Some(serde_json::json!({
            "user_email": req.user_email,
            "dry_run": req.dry_run,
        })),
        admin.ip.as_deref(),
    )
    .await;

    let target_user: Option<(Uuid, String, DateTime<Utc>)> =
        sqlx::query_as("SELECT id, email, created_at FROM users WHERE email = $1")
            .bind(&req.user_email)
            .fetch_optional(&state.pool)
            .await?;

    let Some((target_id, target_email, target_created_at)) = target_user else {
        return Ok(Json(SleepDedupReport {
            dry_run: req.dry_run,
            target_user: None,
            groups: Vec::new(),
            totals: SleepDedupTotals {
                duplicate_groups: 0,
                rows_to_delete: 0,
                audio_events_to_relink: 0,
                phone_pickups_to_relink: 0,
            },
        }));
    };

    // Step 1: find groups with ≥2 rows sharing (actual_bedtime, actual_wake_time).
    let dup_groups: Vec<(DateTime<Utc>, DateTime<Utc>, Vec<Uuid>)> = sqlx::query_as(
        "SELECT actual_bedtime, actual_wake_time, ARRAY_AGG(id ORDER BY created_at) AS ids
         FROM sleep_records
         WHERE user_id = $1
         GROUP BY actual_bedtime, actual_wake_time
         HAVING COUNT(*) > 1
         ORDER BY actual_bedtime DESC",
    )
    .bind(target_id)
    .fetch_all(&state.pool)
    .await?;

    // Step 2: fetch metadata per candidate row.
    let mut groups: Vec<SleepDedupGroup> = Vec::with_capacity(dup_groups.len());
    let mut audio_events_to_relink: i64 = 0;
    let mut phone_pickups_to_relink: i64 = 0;
    let mut rows_to_delete: usize = 0;

    for (actual_bedtime, actual_wake_time, ids) in dup_groups {
        let candidates: Vec<(Uuid, DateTime<Utc>, i64, i64)> = sqlx::query_as(
            "SELECT
                sr.id,
                sr.created_at,
                (SELECT COUNT(*) FROM sleep_audio_events WHERE sleep_record_id = sr.id) AS audio_events,
                (SELECT COUNT(*) FROM phone_pickups WHERE sleep_record_id = sr.id) AS pickups
             FROM sleep_records sr
             WHERE sr.id = ANY($1)",
        )
        .bind(&ids)
        .fetch_all(&state.pool)
        .await?;

        // Sort: most audio_events, then most pickups, then earliest created_at.
        // The winner is index 0 after the sort.
        let mut sorted: Vec<SleepDedupRecordSnapshot> = candidates
            .into_iter()
            .map(
                |(id, created_at, audio_events, phone_pickups)| SleepDedupRecordSnapshot {
                    id,
                    created_at,
                    audio_events,
                    phone_pickups,
                },
            )
            .collect();
        sorted.sort_by(|a, b| {
            b.audio_events
                .cmp(&a.audio_events)
                .then(b.phone_pickups.cmp(&a.phone_pickups))
                .then(a.created_at.cmp(&b.created_at))
        });

        let winner = sorted.remove(0);
        for loser in &sorted {
            audio_events_to_relink += loser.audio_events;
            phone_pickups_to_relink += loser.phone_pickups;
            rows_to_delete += 1;
        }

        groups.push(SleepDedupGroup {
            actual_bedtime,
            actual_wake_time,
            winner,
            losers: sorted,
        });
    }

    let totals = SleepDedupTotals {
        duplicate_groups: groups.len(),
        rows_to_delete,
        audio_events_to_relink,
        phone_pickups_to_relink,
    };

    // Step 3: execute, if asked. dry_run is the default so a slip of the
    // wrist returns a plan rather than wiping rows.
    if !req.dry_run {
        let mut tx = state.pool.begin().await?;

        for group in &groups {
            for loser in &group.losers {
                sqlx::query(
                    "UPDATE sleep_audio_events SET sleep_record_id = $1 WHERE sleep_record_id = $2",
                )
                .bind(group.winner.id)
                .bind(loser.id)
                .execute(&mut *tx)
                .await?;

                sqlx::query(
                    "UPDATE phone_pickups SET sleep_record_id = $1 WHERE sleep_record_id = $2",
                )
                .bind(group.winner.id)
                .bind(loser.id)
                .execute(&mut *tx)
                .await?;

                let res = sqlx::query("DELETE FROM sleep_records WHERE id = $1 AND user_id = $2")
                    .bind(loser.id)
                    .bind(target_id)
                    .execute(&mut *tx)
                    .await?;

                tracing::info!(
                    target: "sleep-audit",
                    user_id = %target_id,
                    sleep_record_id = %loser.id,
                    winner_id = %group.winner.id,
                    rows_affected = res.rows_affected(),
                    caller = "admin/sleep-dedup",
                    "sleep_record deleted (dedup)"
                );
            }
        }

        tx.commit().await?;

        // SSE fires AFTER commit so live clients only learn about deletes
        // that actually landed in RDS.
        for group in &groups {
            for loser in &group.losers {
                state.events.publish(
                    target_id,
                    crate::event_bus::SyncEvent::SleepDeleted { id: loser.id },
                );
            }
        }
    }

    Ok(Json(SleepDedupReport {
        dry_run: req.dry_run,
        target_user: Some(TargetUser {
            id: target_id,
            email: target_email,
            created_at: target_created_at,
        }),
        groups,
        totals,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn like_wildcards_are_escaped() {
        assert_eq!(escape_like("a_b%c\\d"), "a\\_b\\%c\\\\d");
        assert_eq!(escape_like("plain@x.com"), "plain@x.com");
    }

    #[test]
    fn activity_union_substitutes_since_and_limits_each_branch() {
        let sql = activity_union("NOW()", Some(5));
        assert!(!sql.contains("{since}"));
        assert_eq!(sql.matches("LIMIT 5").count(), 8);
        assert_eq!(sql.matches("UNION ALL").count(), 7);
    }
}
