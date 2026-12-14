// `dead_code` is silenced for the whole module while §9.3 ships ahead of
// the feature handlers (§9.4–§9.8) that will consume these items. Drop this
// attribute as soon as the first AI route (weekly insight) lands.
#![allow(dead_code)]

// §9.3 — AI service foundation. Phase-9 features (weekly insight, NL parse,
// coach chat, debrief tagging, anomaly detection) all go through this
// module. Bedrock is reached with the ECS task role; there is no API key.
//
// Security notes:
//   - Never log raw prompts or full model output; use `sampled_log` which
//     truncates and only fires for 1-in-10 calls.
//   - Quota is checked before the Bedrock call and recorded after — never
//     trust the client to self-limit.
//   - Model IDs are public AWS inference-profile identifiers; safe to ship
//     in source.
//   - All AI features are Pro-tier only at launch; the cap below is the
//     "Pro" limit. The free tier blocks at the route layer (not here).

use std::env;
use std::sync::atomic::{AtomicU32, Ordering};

use aws_sdk_bedrockruntime as bedrock;
use axum::http::StatusCode;
use chrono::Utc;
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

/// Cross-region inference profile that fans out across ap-southeast-2 and
/// ap-southeast-4. Used for narrative + tool-calling features.
pub const MODEL_SONNET: &str = "au.anthropic.claude-sonnet-4-6";

/// Cheap classification model — anomaly detection and session-debrief tagging.
pub const MODEL_HAIKU: &str = "au.anthropic.claude-haiku-4-5-20251001-v1:0";

/// Default per-user-per-day request cap. AI is Pro-tier only at launch, so
/// this is the Pro limit. Override with `AI_DAILY_REQUEST_CAP` env var.
///
/// Per-day request cap for Free-tier users. Combined with email-verification
/// gating, this bounds the worst-case cost from a scripted-account flood:
/// N verified accounts × FREE cap × per-call price = total damage. Keeping
/// this tight (50/day) means even 100 fake accounts only burn ~5k Bedrock
/// calls/day — well below the $20 daily billing alarm threshold.
pub const DEFAULT_DAILY_REQUEST_CAP_FREE: i32 = 50;

/// Per-day request cap for Pro-tier users (is_pro = true). Sized to support
/// heavy Coach + sleep-rating + parse-event use without throttling a real
/// power user. Was the single global default before the Free/Pro split.
pub const DEFAULT_DAILY_REQUEST_CAP_PRO: i32 = 500;

/// Max characters logged per prompt/response field when sampling.
const LOG_TRUNCATE_CHARS: usize = 200;

/// 1-in-N sampling for prompt/response logging.
const LOG_SAMPLE_EVERY: u32 = 10;

#[derive(Clone)]
pub struct AiClient {
    bedrock: bedrock::Client,
    daily_request_cap_free: i32,
    daily_request_cap_pro: i32,
    log_counter: std::sync::Arc<AtomicU32>,
}

impl AiClient {
    /// Build a Bedrock client from ambient AWS credentials. On ECS this
    /// picks up the task-role automatically; locally it walks the standard
    /// credential chain (env, profile, IMDS).
    pub async fn new() -> Self {
        // §bedrock-retry — Bedrock intermittently returns a transient
        // ServiceUnavailableException ("Bedrock is unable to process your
        // request") under capacity pressure (HTTP 503). The SDK default retry
        // is standard mode / 3 attempts over a ~3s window, which let some
        // blips through (e.g. an anomaly scan 502'd). Widen to 5 attempts with
        // backoff so chat + background calls ride out short outages. The
        // standard classifier retries 5xx (incl. 503) and throttling; backoff
        // + full jitter are handled by the SDK.
        let retry_config = aws_config::retry::RetryConfig::standard()
            .with_max_attempts(5)
            .with_initial_backoff(std::time::Duration::from_millis(300))
            .with_max_backoff(std::time::Duration::from_secs(5));
        let config = aws_config::from_env()
            .retry_config(retry_config)
            .load()
            .await;
        let bedrock = bedrock::Client::new(&config);
        // Legacy single AI_DAILY_REQUEST_CAP still applies to Pro for
        // backward compatibility with existing task-def env vars.
        let legacy_or_pro = env::var("AI_DAILY_REQUEST_CAP")
            .ok()
            .and_then(|s| s.parse().ok())
            .filter(|n| *n > 0);
        let daily_request_cap_pro = env::var("AI_DAILY_REQUEST_CAP_PRO")
            .ok()
            .and_then(|s| s.parse().ok())
            .filter(|n| *n > 0)
            .or(legacy_or_pro)
            .unwrap_or(DEFAULT_DAILY_REQUEST_CAP_PRO);
        let daily_request_cap_free = env::var("AI_DAILY_REQUEST_CAP_FREE")
            .ok()
            .and_then(|s| s.parse().ok())
            .filter(|n| *n > 0)
            .unwrap_or(DEFAULT_DAILY_REQUEST_CAP_FREE);
        Self {
            bedrock,
            daily_request_cap_free,
            daily_request_cap_pro,
            log_counter: std::sync::Arc::new(AtomicU32::new(0)),
        }
    }

    /// Borrow the underlying Bedrock client. Phase-9 features build their
    /// Converse requests directly with the SDK builder; this avoids
    /// re-implementing the SDK's typed surface.
    pub fn bedrock(&self) -> &bedrock::Client {
        &self.bedrock
    }

    pub fn daily_request_cap_free(&self) -> i32 {
        self.daily_request_cap_free
    }

    pub fn daily_request_cap_pro(&self) -> i32 {
        self.daily_request_cap_pro
    }

    /// Default daily request cap for a tier (no per-user override).
    pub fn tier_cap(&self, is_pro: bool) -> i32 {
        if is_pro {
            self.daily_request_cap_pro
        } else {
            self.daily_request_cap_free
        }
    }

    /// Read today's request count and reject if the user has hit the cap.
    /// Call this *before* invoking Bedrock; pair with `record_usage` after a
    /// successful call.
    pub async fn check_quota(&self, pool: &PgPool, user_id: Uuid) -> Result<(), AppError> {
        // Pull the verification flag + tier in one round-trip so the gate
        // check and the cap selection share a single query.
        let row: Option<(bool, bool, Option<i32>)> = sqlx::query_as(
            "SELECT email_verified, is_pro, ai_daily_limit FROM users WHERE id = $1",
        )
        .bind(user_id)
        .fetch_optional(pool)
        .await?;
        let (verified, is_pro, override_cap) = row.unwrap_or((false, false, None));

        // Email-verification gate. Without this, a scripted attacker can
        // register N throwaway accounts and drain N × daily_cap Bedrock
        // calls with no upper bound on spend.
        if !verified {
            return Err(AppError::new(
                StatusCode::FORBIDDEN,
                "Please verify your email address to use AI features",
            ));
        }

        // An admin-set per-user limit wins over the tier default.
        let cap = override_cap.unwrap_or_else(|| self.tier_cap(is_pro));

        let today = Utc::now().date_naive();
        let used: i32 = sqlx::query_scalar(
            "SELECT COALESCE(requests_used, 0)
               FROM ai_quota
              WHERE user_id = $1 AND day = $2",
        )
        .bind(user_id)
        .bind(today)
        .fetch_optional(pool)
        .await?
        .unwrap_or(0);

        if used >= cap {
            return Err(AppError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Daily AI request limit reached",
            ));
        }
        Ok(())
    }

    /// Upsert today's row, incrementing the per-call counters. Idempotent
    /// for the first call of the day (creates the row); subsequent calls
    /// add to the existing row.
    pub async fn record_usage(
        &self,
        pool: &PgPool,
        user_id: Uuid,
        input_tokens: i64,
        output_tokens: i64,
        cache_read_tokens: i64,
        cache_write_tokens: i64,
    ) -> Result<(), AppError> {
        let today = Utc::now().date_naive();
        sqlx::query(
            "INSERT INTO ai_quota
                 (user_id, day, requests_used,
                  input_tokens_used, output_tokens_used,
                  cache_read_tokens, cache_write_tokens, updated_at)
             VALUES ($1, $2, 1, $3, $4, $5, $6, NOW())
             ON CONFLICT (user_id, day) DO UPDATE
                SET requests_used      = ai_quota.requests_used + 1,
                    input_tokens_used  = ai_quota.input_tokens_used + EXCLUDED.input_tokens_used,
                    output_tokens_used = ai_quota.output_tokens_used + EXCLUDED.output_tokens_used,
                    cache_read_tokens  = ai_quota.cache_read_tokens + EXCLUDED.cache_read_tokens,
                    cache_write_tokens = ai_quota.cache_write_tokens + EXCLUDED.cache_write_tokens,
                    updated_at         = NOW()",
        )
        .bind(user_id)
        .bind(today)
        .bind(input_tokens)
        .bind(output_tokens)
        .bind(cache_read_tokens)
        .bind(cache_write_tokens)
        .execute(pool)
        .await?;
        Ok(())
    }

    /// 1-in-10 sampled log helper. Truncates inputs so a leaked log line
    /// can never contain a full message body. Use this for debug breadcrumbs;
    /// never call `tracing::info!` directly with prompt content.
    pub fn sampled_log(&self, label: &str, snippet: &str) {
        let n = self.log_counter.fetch_add(1, Ordering::Relaxed);
        if !n.is_multiple_of(LOG_SAMPLE_EVERY) {
            return;
        }
        let truncated: String = snippet.chars().take(LOG_TRUNCATE_CHARS).collect();
        tracing::info!(target: "ai", "{label}: {truncated}");
    }
}
