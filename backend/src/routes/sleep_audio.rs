use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use uuid::Uuid;

use crate::config::AppState;
use crate::error::AppError;
use crate::middleware::auth::Claims;
use crate::models::sleep_audio::{
    AttachClipRequest, BatchCreateSleepAudioEvents, ClipPlaybackUrlResponse, ClipUploadUrlResponse,
    CreateSleepAudioEvent, SleepAudioEvent, SleepAudioEventResponse,
};
use crate::sleep_audio_clips::{CLIP_CONTENT_TYPE, MAX_CLIP_BYTES};

// One sleep session usually produces 0-200 debounced events (snore-heavy
// users push the upper end). 2000 is the abuse cap — a malicious client
// shouldn't be able to flood the table from a single sync.
const MAX_BATCH: usize = 2000;

/// §10.x — Independent clip recording is Pro-tier only. Reads the
/// dedicated `is_pro` column added in migration 027. Existing admins
/// were backfilled to is_pro=true so the dev account keeps access; new
/// Pro accounts will land via Play Billing webhooks in Phase 11.
async fn require_pro_tier(pool: &sqlx::PgPool, user_id: Uuid) -> Result<(), AppError> {
    let is_pro: bool = sqlx::query_scalar("SELECT is_pro FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(pool)
        .await?
        .unwrap_or(false);
    if !is_pro {
        return Err(AppError::new(
            StatusCode::PAYMENT_REQUIRED,
            "Sleep-audio clip recording is a Pro-tier feature",
        ));
    }
    Ok(())
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/sleep-audio-events/batch", post(batch_create))
        .route("/sleep-audio-events", get(list))
        .route("/sleep-audio-events/clip-upload-url", post(clip_upload_url))
        .route("/sleep-audio-events/:id/clip", post(attach_clip))
        .route("/sleep-audio-events/:id/clip", delete(delete_clip))
        .route("/sleep-audio-events/:id/clip-url", get(clip_playback_url))
        .route("/sleep-audio-events/:id/clip-bytes", get(clip_bytes))
}

#[derive(serde::Deserialize)]
struct ListQuery {
    sleep_record_id: Uuid,
}

#[derive(serde::Deserialize)]
struct ClipUploadUrlRequest {
    event_id: Uuid,
}

fn parse_user_id(claims: &Claims) -> Result<Uuid, AppError> {
    claims
        .sub
        .parse::<Uuid>()
        .map_err(|_| AppError::new(StatusCode::UNAUTHORIZED, "Invalid token"))
}

fn validate_event(e: &CreateSleepAudioEvent) -> Result<(), AppError> {
    // §10.x — event_type now includes 'sleep_talk' alongside the original
    // 'snore' + 'cough'. Anything else is a malformed client; reject early
    // rather than letting the CHECK constraint fail the whole batch.
    if !matches!(e.event_type.as_str(), "snore" | "cough" | "sleep_talk") {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "event_type must be 'snore', 'cough', or 'sleep_talk'",
        ));
    }
    if e.ended_at < e.started_at {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "ended_at must be >= started_at",
        ));
    }
    if !(0.0..=1.0).contains(&e.peak_confidence) {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "peak_confidence must be in [0.0, 1.0]",
        ));
    }
    Ok(())
}

async fn owns_sleep_record(
    pool: &sqlx::PgPool,
    user_id: Uuid,
    sleep_record_id: Uuid,
) -> Result<(), AppError> {
    let owns: Option<(Uuid,)> =
        sqlx::query_as("SELECT id FROM sleep_records WHERE id = $1 AND user_id = $2")
            .bind(sleep_record_id)
            .bind(user_id)
            .fetch_optional(pool)
            .await?;
    if owns.is_none() {
        // §v2.16.3-debug — Log what the client tried to upload to so we
        // can cross-reference with /sleep create traces. The pair
        // (user_id, sleep_record_id) tells us if the client is using a
        // UUID that was never actually returned by /sleep, or if it's a
        // legitimate stale-state case.
        tracing::warn!(
            target: "sleep-audit",
            user_id = %user_id,
            sleep_record_id = %sleep_record_id,
            "owns_sleep_record returned 403 — record not found for user"
        );
        return Err(AppError::new(
            StatusCode::FORBIDDEN,
            "Invalid sleep_record_id",
        ));
    }
    Ok(())
}

/// Fetch an event by id, scoped to the caller. Returns 404 (not 403) when
/// the event exists but belongs to someone else — same surface either way
/// so cross-user enumeration is indistinguishable from a typoed id.
async fn fetch_owned_event(
    pool: &sqlx::PgPool,
    user_id: Uuid,
    event_id: Uuid,
) -> Result<SleepAudioEvent, AppError> {
    let row: Option<SleepAudioEvent> = sqlx::query_as::<_, SleepAudioEvent>(
        "SELECT * FROM sleep_audio_events WHERE id = $1 AND user_id = $2",
    )
    .bind(event_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    row.ok_or_else(|| AppError::new(StatusCode::NOT_FOUND, "Sleep audio event not found"))
}

async fn batch_create(
    State(state): State<AppState>,
    claims: Claims,
    Json(input): Json<BatchCreateSleepAudioEvents>,
) -> Result<(StatusCode, Json<Vec<SleepAudioEventResponse>>), AppError> {
    let user_id = parse_user_id(&claims)?;

    if input.events.is_empty() {
        return Ok((StatusCode::CREATED, Json(Vec::new())));
    }
    if input.events.len() > MAX_BATCH {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            format!("batch too large (max {} events)", MAX_BATCH),
        ));
    }

    // Without this check a malicious client could attach events to another
    // user's sleep_record via the FK. Same pattern as phone_pickups.
    owns_sleep_record(&state.pool, user_id, input.sleep_record_id).await?;

    for e in &input.events {
        validate_event(e)?;
    }

    // Single multi-row INSERT — one round-trip to RDS regardless of batch
    // size. QueryBuilder is the SQLx-idiomatic way to do this; the per-row
    // alternative would be N+2 round-trips inside an explicit transaction.
    //
    // §10.x-fix — Honour client-supplied id so the same UUID identifies the
    // row on phone, in Room, and in subsequent clip-attach / delete /
    // playback calls. Falls back to a fresh server UUID when the client
    // omits it (pre-v2.14.1 callers).
    let mut qb = sqlx::QueryBuilder::<sqlx::Postgres>::new(
        "INSERT INTO sleep_audio_events \
         (id, user_id, sleep_record_id, event_type, started_at, ended_at, peak_confidence) ",
    );
    qb.push_values(input.events.iter(), |mut b, e| {
        b.push_bind(e.id.unwrap_or_else(Uuid::new_v4))
            .push_bind(user_id)
            .push_bind(input.sleep_record_id)
            .push_bind(&e.event_type)
            .push_bind(e.started_at)
            .push_bind(e.ended_at)
            .push_bind(e.peak_confidence);
    });
    qb.push(" RETURNING *");

    let rows = qb
        .build_query_as::<SleepAudioEvent>()
        .fetch_all(&state.pool)
        .await?;

    let responses: Vec<SleepAudioEventResponse> = rows.into_iter().map(Into::into).collect();
    Ok((StatusCode::CREATED, Json(responses)))
}

async fn list(
    State(state): State<AppState>,
    claims: Claims,
    Query(params): Query<ListQuery>,
) -> Result<Json<Vec<SleepAudioEventResponse>>, AppError> {
    let user_id = parse_user_id(&claims)?;

    owns_sleep_record(&state.pool, user_id, params.sleep_record_id).await?;

    let rows = sqlx::query_as::<_, SleepAudioEvent>(
        "SELECT * FROM sleep_audio_events
         WHERE user_id = $1 AND sleep_record_id = $2
         ORDER BY started_at ASC",
    )
    .bind(user_id)
    .bind(params.sleep_record_id)
    .fetch_all(&state.pool)
    .await?;

    let responses: Vec<SleepAudioEventResponse> = rows.into_iter().map(Into::into).collect();
    Ok(Json(responses))
}

/// Issue a presigned PUT URL for a clip upload. The backend generates the
/// S3 key (so the client can't write outside its own prefix) and returns
/// it; the client uploads, then calls `attach_clip` with the same key.
///
/// Idempotency: re-requesting against an already-clipped event 409s rather
/// than silently leaking a second key — the per-clip delete is the only
/// way to free the slot, which keeps storage accounting honest.
async fn clip_upload_url(
    State(state): State<AppState>,
    claims: Claims,
    Json(input): Json<ClipUploadUrlRequest>,
) -> Result<Json<ClipUploadUrlResponse>, AppError> {
    let user_id = parse_user_id(&claims)?;
    require_pro_tier(&state.pool, user_id).await?;

    let store = state.sleep_audio_clips.as_ref().ok_or_else(|| {
        AppError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "Clip storage not configured",
        )
    })?;

    let event = fetch_owned_event(&state.pool, user_id, input.event_id).await?;
    if event.clip_s3_key.is_some() {
        return Err(AppError::new(
            StatusCode::CONFLICT,
            "Event already has a clip attached",
        ));
    }

    let key = store.new_clip_key(user_id);
    let put_url = store.presign_put(&key).await.map_err(|e| {
        tracing::error!("presign upload URL failed: {e:?}");
        AppError::new(StatusCode::BAD_GATEWAY, "Failed to presign upload URL")
    })?;

    Ok(Json(ClipUploadUrlResponse {
        put_url,
        s3_key: key,
        content_type: CLIP_CONTENT_TYPE,
        max_bytes: MAX_CLIP_BYTES,
        expires_in_secs: 5 * 60,
    }))
}

/// Bind a successfully-uploaded clip to its event row. The phone has just
/// PUT the AAC bytes to `s3_key`; we trust the key only if it matches the
/// caller's prefix (defense against replay with another user's leaked key).
async fn attach_clip(
    State(state): State<AppState>,
    claims: Claims,
    Path(event_id): Path<Uuid>,
    Json(input): Json<AttachClipRequest>,
) -> Result<Json<SleepAudioEventResponse>, AppError> {
    let user_id = parse_user_id(&claims)?;
    require_pro_tier(&state.pool, user_id).await?;

    // Reject keys that don't live under the caller's prefix — the prefix is
    // server-generated in `clip_upload_url`, so a mismatch means the client
    // is trying to attach someone else's key (or a forged one).
    let expected_prefix = format!("u/{}/", user_id);
    if !input.s3_key.starts_with(&expected_prefix) || input.s3_key.contains("..") {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "Invalid s3_key for this user",
        ));
    }
    if input.duration_ms <= 0 || input.duration_ms > 60_000 {
        return Err(AppError::new(
            StatusCode::BAD_REQUEST,
            "duration_ms out of range (1..=60000)",
        ));
    }

    let event = fetch_owned_event(&state.pool, user_id, event_id).await?;
    if event.clip_s3_key.is_some() {
        return Err(AppError::new(
            StatusCode::CONFLICT,
            "Event already has a clip attached",
        ));
    }

    let updated: SleepAudioEvent = sqlx::query_as::<_, SleepAudioEvent>(
        "UPDATE sleep_audio_events
            SET clip_s3_key = $1, clip_duration_ms = $2
          WHERE id = $3 AND user_id = $4
          RETURNING *",
    )
    .bind(&input.s3_key)
    .bind(input.duration_ms)
    .bind(event_id)
    .bind(user_id)
    .fetch_one(&state.pool)
    .await?;

    // §10.x-fix (v2.14.2) — Notify any connected web-dashboard client so
    // the Sleep page's "Sleep sounds — Last night" card refetches and the
    // ▶ icons appear without requiring a manual page refresh. Per-clip
    // emit is fine: the refetch is a single cheap GET, and a snore-heavy
    // night usually has < 20 attach calls spread over a few seconds.
    state.events.publish(
        user_id,
        crate::event_bus::SyncEvent::SleepAudioClipsChanged {
            sleep_record_id: updated.sleep_record_id,
        },
    );

    Ok(Json(updated.into()))
}

/// Issue a short-lived presigned GET so the client can stream playback.
/// Generated fresh on every play tap; the URL is intentionally short-lived
/// because caching it client-side would extend the window where a leaked
/// URL is replayable.
async fn clip_playback_url(
    State(state): State<AppState>,
    claims: Claims,
    Path(event_id): Path<Uuid>,
) -> Result<Json<ClipPlaybackUrlResponse>, AppError> {
    let user_id = parse_user_id(&claims)?;
    require_pro_tier(&state.pool, user_id).await?;

    let store = state.sleep_audio_clips.as_ref().ok_or_else(|| {
        AppError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "Clip storage not configured",
        )
    })?;

    let event = fetch_owned_event(&state.pool, user_id, event_id).await?;
    let key = event
        .clip_s3_key
        .as_ref()
        .ok_or_else(|| AppError::new(StatusCode::NOT_FOUND, "Event has no clip"))?;

    let get_url = store.presign_get(key).await.map_err(|e| {
        tracing::error!("presign playback URL failed: {e:?}");
        AppError::new(StatusCode::BAD_GATEWAY, "Failed to presign playback URL")
    })?;

    Ok(Json(ClipPlaybackUrlResponse {
        get_url,
        expires_in_secs: 60,
    }))
}

/// §10.x-fix (v2.14.4) — Same-origin (well, same-API-origin) audio bytes
/// for the web dashboard. The presigned-S3 + audio-element path had three
/// failed attempts at fixing cross-origin issues (MIME, bucket CORS,
/// blob URL via direct S3 fetch). All hit some variant of CORS preflight
/// or gloo-net "Failed to fetch". This endpoint side-steps it entirely:
/// browser → api.ultiqapp.com (already CORS-allowed for app.ultiqapp.com),
/// backend → S3 via ECS task role IAM, then stream the bytes back. Audio
/// element wraps the response in a Blob and plays.
///
/// Android keeps using `clip-url` (presigned) because MediaPlayer handles
/// the cross-origin URL fine and we don't want to double the bandwidth
/// through the backend for mobile.
async fn clip_bytes(
    State(state): State<AppState>,
    claims: Claims,
    Path(event_id): Path<Uuid>,
) -> Result<axum::response::Response, AppError> {
    let user_id = parse_user_id(&claims)?;
    tracing::info!(target: "sleep-audio", "clip-bytes start: user={user_id} event={event_id}");
    require_pro_tier(&state.pool, user_id).await?;

    let store = state.sleep_audio_clips.as_ref().ok_or_else(|| {
        AppError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "Clip storage not configured",
        )
    })?;

    let event = fetch_owned_event(&state.pool, user_id, event_id).await?;
    let key = event
        .clip_s3_key
        .as_ref()
        .ok_or_else(|| AppError::new(StatusCode::NOT_FOUND, "Event has no clip"))?;
    tracing::info!(target: "sleep-audio", "clip-bytes fetching s3 key={key}");

    let bytes = store.get_bytes(key).await.map_err(|e| {
        tracing::warn!(target: "sleep-audio", "clip-bytes fetch failed for {key}: {e}");
        AppError::new(StatusCode::BAD_GATEWAY, "Couldn't fetch clip")
    })?;
    tracing::info!(target: "sleep-audio", "clip-bytes returning {} bytes for event={event_id}", bytes.len());

    // §10.x-fix (v2.14.5) — Construct the response explicitly with
    // axum::body::Bytes instead of relying on Vec<u8>'s IntoResponse impl.
    // The user reported web playback still failed with 0:00 after v2.14.4
    // even though the endpoint is reachable + CORS preflight succeeds.
    // Going explicit guarantees the body is a single chunk with the
    // correct Content-Length + Content-Type headers.
    let body = axum::body::Bytes::from(bytes);
    let content_length = body.len();
    let resp = axum::http::Response::builder()
        .status(axum::http::StatusCode::OK)
        .header(axum::http::header::CONTENT_TYPE, "audio/mp4")
        .header(axum::http::header::CONTENT_LENGTH, content_length)
        .header(axum::http::header::CACHE_CONTROL, "private, no-store")
        .body(axum::body::Body::from(body))
        .map_err(|e| {
            tracing::error!(target: "sleep-audio", "clip-bytes response build failed: {e}");
            AppError::new(StatusCode::INTERNAL_SERVER_ERROR, "Response build failed")
        })?;
    Ok(resp)
}

/// Delete a single clip (keeps the detection event row). S3 deletion is
/// best-effort: if it fails we still NULL the columns so the row no longer
/// points at an unreachable object, and the lifecycle rule will clean up
/// the orphan within 30 days. Idempotent — a second call on an already-NULL
/// row 204s rather than 404s.
async fn delete_clip(
    State(state): State<AppState>,
    claims: Claims,
    Path(event_id): Path<Uuid>,
) -> Result<StatusCode, AppError> {
    let user_id = parse_user_id(&claims)?;
    require_pro_tier(&state.pool, user_id).await?;

    let store = state.sleep_audio_clips.as_ref().ok_or_else(|| {
        AppError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "Clip storage not configured",
        )
    })?;

    let event = fetch_owned_event(&state.pool, user_id, event_id).await?;
    let Some(key) = event.clip_s3_key.as_ref() else {
        return Ok(StatusCode::NO_CONTENT);
    };

    if let Err(e) = store.delete(key).await {
        tracing::warn!(target: "sleep-audio", "S3 delete failed for {key}: {e:?} — clearing row anyway");
    }

    sqlx::query(
        "UPDATE sleep_audio_events
            SET clip_s3_key = NULL, clip_duration_ms = NULL
          WHERE id = $1 AND user_id = $2",
    )
    .bind(event_id)
    .bind(user_id)
    .execute(&state.pool)
    .await?;

    // §10.x-fix (v2.14.2) — Same broadcast as attach. The Sleep page
    // refetches and the row drops its ▶ in any other open browser tab.
    state.events.publish(
        user_id,
        crate::event_bus::SyncEvent::SleepAudioClipsChanged {
            sleep_record_id: event.sleep_record_id,
        },
    );

    Ok(StatusCode::NO_CONTENT)
}
