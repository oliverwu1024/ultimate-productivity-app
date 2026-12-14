use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{Datelike, NaiveDate, Utc};
use uuid::Uuid;

use crate::config::AppState;
use crate::error::AppError;
use crate::event_bus::SyncEvent;
use crate::middleware::auth::Claims;
use crate::models::sleep::{CreateSleepRecord, SleepRecord, SleepStats};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/sleep", post(create).get(list))
        .route("/sleep/stats", get(stats))
        .route("/sleep/:id", get(get_one).put(update).delete(remove))
}

#[derive(serde::Deserialize)]
struct SleepQuery {
    start: Option<NaiveDate>,
    end: Option<NaiveDate>,
}

#[derive(serde::Deserialize)]
struct StatsQuery {
    range: Option<String>,
    start: Option<NaiveDate>,
    end: Option<NaiveDate>,
}

fn parse_user_id(claims: &Claims) -> Result<Uuid, AppError> {
    claims
        .sub
        .parse::<Uuid>()
        .map_err(|_| AppError::new(StatusCode::UNAUTHORIZED, "Invalid token"))
}

async fn create(
    State(state): State<AppState>,
    claims: Claims,
    Json(input): Json<CreateSleepRecord>,
) -> Result<(StatusCode, Json<SleepRecord>), AppError> {
    let user_id = parse_user_id(&claims)?;

    if input.actual_bedtime >= input.actual_wake_time {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "actual_bedtime must be before actual_wake_time",
        ));
    }
    if input.quality_rating < 1 || input.quality_rating > 5 {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "quality_rating must be between 1 and 5",
        ));
    }
    if input.phone_pickups < 0 {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "phone_pickups must be >= 0",
        ));
    }
    crate::routes::validation::cap_chars_opt(
        &input.notes,
        crate::routes::validation::MAX_NOTES_CHARS,
        "notes",
    )?;

    // §v2.16.15 — Idempotent insert. Client may supply an `id`; we
    // upsert on PK conflict (DO NOTHING) so retries of the same logical
    // sleep record collapse onto one row instead of spawning duplicates.
    // Pre-v2.16.15 clients omit `id` → server-side default fires.
    //
    // The duplicate-spam pattern this kills:
    //   1. Network blip on End Sleep → createSleepRecord falls back to
    //      a local row with random UUID, isSynced=false.
    //   2. Worker / syncAll retries POST → backend INSERT created a
    //      brand-new row each time (no UNIQUE, no ON CONFLICT).
    //   3. Self-heal markUnsynced loop (now removed in v2.16.14) made
    //      this fire repeatedly.
    // Now the client sends the same UUID on every retry, the conflict
    // path returns the existing row, and the catch chain is bounded.
    let supplied_id = input.id.unwrap_or_else(Uuid::new_v4);

    // §tz-anchor — stamp the record with the user's tz at logging time, so
    // its wall-clock survives a later move. At creation the user's current
    // tz IS the recording tz.
    let recorded_tz = crate::tz::fetch_user_tz(&state.pool, user_id).await?;
    let inserted = sqlx::query_as::<_, SleepRecord>(
        "INSERT INTO sleep_records
            (id, user_id, target_bedtime, target_wake_time, actual_bedtime, actual_wake_time,
             quality_rating, phone_pickups, total_phone_minutes, notes, recorded_tz, is_nap)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO NOTHING
         RETURNING *",
    )
    .bind(supplied_id)
    .bind(user_id)
    .bind(input.target_bedtime)
    .bind(input.target_wake_time)
    .bind(input.actual_bedtime)
    .bind(input.actual_wake_time)
    .bind(input.quality_rating)
    .bind(input.phone_pickups)
    .bind(input.total_phone_minutes)
    .bind(&input.notes)
    .bind(&recorded_tz)
    .bind(input.is_nap)
    .fetch_optional(&state.pool)
    .await?;

    let (status, record) = match inserted {
        Some(row) => {
            state
                .events
                .publish(user_id, SyncEvent::SleepCreated(row.clone()));
            (StatusCode::CREATED, row)
        }
        None => {
            // Conflict path — id already exists. Return the existing row
            // if it belongs to this user; otherwise treat as a 409
            // (different user owns this UUID — astronomically unlikely
            // with v4 random UUIDs, but defence-in-depth).
            let existing: Option<SleepRecord> =
                sqlx::query_as("SELECT * FROM sleep_records WHERE id = $1 AND user_id = $2")
                    .bind(supplied_id)
                    .bind(user_id)
                    .fetch_optional(&state.pool)
                    .await?;
            let row = existing.ok_or_else(|| {
                AppError::new(StatusCode::CONFLICT, "id already exists for another user")
            })?;
            tracing::info!(
                target: "sleep-audit",
                user_id = %user_id,
                sleep_record_id = %supplied_id,
                caller = "POST /sleep idempotent retry",
                "duplicate POST collapsed onto existing row"
            );
            // No SleepCreated re-publish — the row already exists, all
            // clients have seen it via the original create event.
            (StatusCode::OK, row)
        }
    };

    Ok((status, Json(record)))
}

async fn list(
    State(state): State<AppState>,
    claims: Claims,
    Query(params): Query<SleepQuery>,
) -> Result<Json<Vec<SleepRecord>>, AppError> {
    let user_id = parse_user_id(&claims)?;

    let end = params
        .end
        .unwrap_or_else(|| Utc::now().date_naive())
        .and_hms_opt(23, 59, 59)
        .unwrap()
        .and_utc();

    let start = params
        .start
        .unwrap_or_else(|| (Utc::now() - chrono::Duration::days(30)).date_naive())
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_utc();

    let records = sqlx::query_as::<_, SleepRecord>(
        "SELECT * FROM sleep_records
         WHERE user_id = $1 AND actual_bedtime BETWEEN $2 AND $3
         ORDER BY actual_bedtime DESC",
    )
    .bind(user_id)
    .bind(start)
    .bind(end)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(records))
}

async fn get_one(
    State(state): State<AppState>,
    claims: Claims,
    Path(id): Path<Uuid>,
) -> Result<Json<SleepRecord>, AppError> {
    let user_id = parse_user_id(&claims)?;

    let record = sqlx::query_as::<_, SleepRecord>(
        "SELECT * FROM sleep_records WHERE id = $1 AND user_id = $2",
    )
    .bind(id)
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::new(StatusCode::NOT_FOUND, "Sleep record not found"))?;

    Ok(Json(record))
}

async fn update(
    State(state): State<AppState>,
    claims: Claims,
    Path(id): Path<Uuid>,
    Json(input): Json<CreateSleepRecord>,
) -> Result<Json<SleepRecord>, AppError> {
    let user_id = parse_user_id(&claims)?;

    if input.actual_bedtime >= input.actual_wake_time {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "actual_bedtime must be before actual_wake_time",
        ));
    }
    if input.quality_rating < 1 || input.quality_rating > 5 {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "quality_rating must be between 1 and 5",
        ));
    }
    if input.phone_pickups < 0 {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "phone_pickups must be >= 0",
        ));
    }
    crate::routes::validation::cap_chars_opt(
        &input.notes,
        crate::routes::validation::MAX_NOTES_CHARS,
        "notes",
    )?;

    let record = sqlx::query_as::<_, SleepRecord>(
        "UPDATE sleep_records
         SET target_bedtime = $1, target_wake_time = $2,
             actual_bedtime = $3, actual_wake_time = $4,
             quality_rating = $5, phone_pickups = $6,
             total_phone_minutes = $7, notes = $8, is_nap = $9, updated_at = NOW()
         WHERE id = $10 AND user_id = $11
         RETURNING *",
    )
    .bind(input.target_bedtime)
    .bind(input.target_wake_time)
    .bind(input.actual_bedtime)
    .bind(input.actual_wake_time)
    .bind(input.quality_rating)
    .bind(input.phone_pickups)
    .bind(input.total_phone_minutes)
    .bind(&input.notes)
    .bind(input.is_nap)
    .bind(id)
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::new(StatusCode::NOT_FOUND, "Sleep record not found"))?;

    state
        .events
        .publish(user_id, SyncEvent::SleepUpdated(record.clone()));

    Ok(Json(record))
}

async fn remove(
    State(state): State<AppState>,
    claims: Claims,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    let user_id = parse_user_id(&claims)?;

    // Clip objects outlive their (cascade-deleted) audio events otherwise.
    let clip_keys =
        crate::sleep_audio_clips::clip_keys_for_sleep_record(&state.pool, user_id, id).await?;

    let result = sqlx::query("DELETE FROM sleep_records WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(&state.pool)
        .await?;

    if result.rows_affected() == 0 {
        return Err(AppError::new(
            StatusCode::NOT_FOUND,
            "Sleep record not found",
        ));
    }

    // §v2.16.1 — Audit trail for sleep_record deletions. Lets us answer
    // "when/who/why did this row disappear" when an Android client hits
    // the v2.16.1 403-self-heal path. Searchable in CloudWatch Logs
    // Insights via target=sleep-audit + sleep_record_id.
    tracing::info!(
        target: "sleep-audit",
        user_id = %user_id,
        sleep_record_id = %id,
        caller = "DELETE /sleep-records/:id",
        "sleep_record deleted"
    );
    crate::sleep_audio_clips::purge_clip_keys(state.sleep_audio_clips.as_ref(), user_id, clip_keys);

    state
        .events
        .publish(user_id, SyncEvent::SleepDeleted { id });

    Ok(StatusCode::NO_CONTENT)
}

async fn stats(
    State(state): State<AppState>,
    claims: Claims,
    Query(params): Query<StatsQuery>,
) -> Result<Json<SleepStats>, AppError> {
    let user_id = parse_user_id(&claims)?;
    let now = Utc::now();
    // §i18n (v2.13.9) — Calendar boundaries (this_monday, first_of_month)
    // computed in user-local. UTC->local at the day-boundary edge case
    // (e.g. user in NZ Sunday night) means "this week" used to start on
    // the wrong Monday. Now matches what the user's clock would say.
    let tz_str = crate::tz::fetch_user_tz(&state.pool, user_id).await?;

    let range = params.range.as_deref().unwrap_or("month");

    // §wave2 — "week" now means the CURRENT calendar week (Mon..now) in
    // the user's local tz. The old rolling-7-day window is still
    // reachable via `rolling_week`. Sleep tab calls `this_week` /
    // `last_week` / `this_month` / `last_month` for the stats grid.
    let today = crate::tz::user_today(&tz_str);
    let days_since_monday = today.weekday().num_days_from_monday() as i64;
    let this_monday = today - chrono::Duration::days(days_since_monday);
    let last_monday = this_monday - chrono::Duration::days(7);
    let last_sunday_end = this_monday - chrono::Duration::days(1);
    let first_of_month = today.with_day(1).unwrap_or(today);
    let last_month_end = first_of_month - chrono::Duration::days(1);
    let first_of_last_month = last_month_end.with_day(1).unwrap_or(last_month_end);

    // §sleep-day (v2.13.17) — Range windows now use sleep-day semantics:
    // a sleep whose bedtime is Tue 02:00 local is counted under Monday's
    // sleep_day, not Tuesday's. Window math goes through
    // `sleep_day_window_utc` instead of `user_local_day_utc_range` so the
    // UTC bounds align with sleep-day boundaries (6 am local rolls the
    // day over). Rolling windows (`rolling_week`, default 30d) are
    // unchanged — they're "last N days from now" regardless of bucket.
    let (start, end) = match range {
        "rolling_week" => (now - chrono::Duration::days(7), now),
        "week" | "this_week" | "calendar_week" => {
            let (s, _) = crate::tz::sleep_day_window_utc(&tz_str, this_monday, today);
            (s, now)
        }
        "last_week" => crate::tz::sleep_day_window_utc(&tz_str, last_monday, last_sunday_end),
        "this_month" => {
            let (s, _) = crate::tz::sleep_day_window_utc(&tz_str, first_of_month, today);
            (s, now)
        }
        "last_month" => {
            crate::tz::sleep_day_window_utc(&tz_str, first_of_last_month, last_month_end)
        }
        "custom" => {
            let start_d = params.start.ok_or_else(|| {
                AppError::new(
                    StatusCode::BAD_REQUEST,
                    "start date required for custom range",
                )
            })?;
            let end_d = params.end.ok_or_else(|| {
                AppError::new(
                    StatusCode::BAD_REQUEST,
                    "end date required for custom range",
                )
            })?;
            crate::tz::sleep_day_window_utc(&tz_str, start_d, end_d)
        }
        _ => (now - chrono::Duration::days(30), now),
    };

    // Fetch the user's personal sleep target — applied uniformly across all records in the window.
    let target_minutes: i32 =
        sqlx::query_scalar("SELECT sleep_target_minutes FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_optional(&state.pool)
            .await?
            .ok_or_else(|| AppError::new(StatusCode::UNAUTHORIZED, "User not found"))?;

    let records = sqlx::query_as::<_, SleepRecord>(
        "SELECT * FROM sleep_records
         WHERE user_id = $1 AND actual_bedtime BETWEEN $2 AND $3
         ORDER BY actual_bedtime DESC",
    )
    .bind(user_id)
    .bind(start)
    .bind(end)
    .fetch_all(&state.pool)
    .await?;

    // §last-night — averages are NIGHTS ONLY; naps are counted separately so
    // the card can show a "Naps" stat without them skewing the means.
    let night_records: Vec<&SleepRecord> = records.iter().filter(|r| !r.is_nap).collect();
    let nap_count = (records.len() - night_records.len()) as i64;
    if night_records.is_empty() {
        return Ok(Json(SleepStats {
            avg_duration_minutes: 0.0,
            avg_quality: 0.0,
            total_records: 0,
            debt_minutes: 0.0,
            extra_minutes: 0.0,
            sleep_target_minutes: target_minutes,
            avg_phone_pickups: 0.0,
            best_quality_day: None,
            worst_quality_day: None,
            nap_count,
        }));
    }

    let count = night_records.len() as f64;
    let target_mins = target_minutes as f64;
    let mut total_duration_mins = 0.0;
    let mut total_quality = 0.0;
    let mut total_pickups = 0.0;
    let mut debt_mins = 0.0;
    let mut extra_mins = 0.0;
    let mut best: Option<(i16, String)> = None;
    let mut worst: Option<(i16, String)> = None;

    for r in &night_records {
        let actual_mins = (r.actual_wake_time - r.actual_bedtime).num_minutes() as f64;
        total_duration_mins += actual_mins;
        total_quality += r.quality_rating as f64;
        total_pickups += r.phone_pickups as f64;

        // Asymmetric: undersleeping accrues debt; oversleeping fills the "extra" bucket.
        // The two never cancel — they're separate metrics.
        let delta = actual_mins - target_mins;
        if delta < 0.0 {
            debt_mins += -delta;
        } else {
            extra_mins += delta;
        }

        // §sleep-day — Best/worst day labels reflect the sleep_day the
        // record belongs to (e.g. a Tue 02:00 bedtime shows as "Monday"
        // because that's the night it covers). Previously formatted the
        // raw UTC date, which was both timezone-wrong and bucket-wrong.
        let day = crate::tz::sleep_day_for(
            r.actual_bedtime,
            r.recorded_tz.as_deref().unwrap_or(&tz_str),
        )
        .format("%Y-%m-%d")
        .to_string();
        match &best {
            None => best = Some((r.quality_rating, day.clone())),
            Some((q, _)) if r.quality_rating > *q => best = Some((r.quality_rating, day.clone())),
            _ => {}
        }
        match &worst {
            None => worst = Some((r.quality_rating, day.clone())),
            Some((q, _)) if r.quality_rating < *q => worst = Some((r.quality_rating, day.clone())),
            _ => {}
        }
    }

    Ok(Json(SleepStats {
        avg_duration_minutes: total_duration_mins / count,
        avg_quality: total_quality / count,
        total_records: night_records.len() as i64,
        debt_minutes: debt_mins,
        extra_minutes: extra_mins,
        sleep_target_minutes: target_minutes,
        avg_phone_pickups: total_pickups / count,
        best_quality_day: best.map(|(_, d)| d),
        worst_quality_day: worst.map(|(_, d)| d),
        nap_count,
    }))
}
