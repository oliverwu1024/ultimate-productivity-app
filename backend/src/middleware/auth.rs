use axum::async_trait;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use chrono::{DateTime, Duration, Utc};
use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::config::{AppState, JWT_AUDIENCE, JWT_ISSUER};

#[derive(Debug, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub exp: usize,
    pub iat: usize,
    pub iss: String,
    pub aud: String,
    /// Per-user revocation counter. Bumped on password change / reset so any
    /// previously-issued token (with the lower `tv`) stops validating.
    pub tv: i32,
}

/// Build the validator used everywhere a JWT is decoded. Pins HS256, issuer,
/// audience, and required claims so unrelated tokens (future SSE tickets,
/// password reset tokens, etc.) can never be substituted.
pub fn jwt_validator() -> Validation {
    let mut v = Validation::new(Algorithm::HS256);
    v.set_issuer(&[JWT_ISSUER]);
    v.set_audience(&[JWT_AUDIENCE]);
    v.set_required_spec_claims(&["exp", "sub", "aud", "iss"]);
    v.leeway = 30;
    v
}

#[async_trait]
impl FromRequestParts<AppState> for Claims {
    type Rejection = (StatusCode, String);

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let auth_header = parts
            .headers
            .get("Authorization")
            .and_then(|v| v.to_str().ok())
            .ok_or((
                StatusCode::UNAUTHORIZED,
                "Missing authorization header".into(),
            ))?;

        let token = auth_header.strip_prefix("Bearer ").ok_or((
            StatusCode::UNAUTHORIZED,
            "Invalid authorization format".into(),
        ))?;

        // jsonwebtoken 12: from_secret is fallible (rejects an empty secret).
        let key = DecodingKey::from_secret(state.config.jwt_secret.as_bytes()).map_err(|_| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "JWT secret misconfigured".into(),
            )
        })?;
        let token_data = decode::<Claims>(token, &key, &jwt_validator())
            .map_err(|_| (StatusCode::UNAUTHORIZED, "Invalid or expired token".into()))?;

        // Revocation check: token's `tv` must match the user's current
        // token_version. Out-of-date tokens (issued before a password change
        // / reset) are rejected here, even though the JWT signature is valid.
        let user_id = token_data
            .claims
            .sub
            .parse::<Uuid>()
            .map_err(|_| (StatusCode::UNAUTHORIZED, "Invalid token subject".into()))?;
        #[allow(clippy::type_complexity)]
        let row: Option<(
            i32,
            Option<DateTime<Utc>>,
            Option<DateTime<Utc>>,
            Option<String>,
            Option<String>,
            Option<String>,
        )> = sqlx::query_as(
            "SELECT token_version, suspended_at, last_seen_at, last_client, app_version, install_source
               FROM users WHERE id = $1",
        )
        .bind(user_id)
                .fetch_optional(&state.pool)
                .await
                .map_err(|_| {
                    (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        "auth lookup failed".into(),
                    )
                })?;
        let (current_tv, suspended_at, last_seen_at, last_client, app_version, install_source) =
            row.ok_or((StatusCode::UNAUTHORIZED, "Invalid or expired token".into()))?;
        if current_tv != token_data.claims.tv {
            return Err((StatusCode::UNAUTHORIZED, "Invalid or expired token".into()));
        }
        if suspended_at.is_some() {
            return Err((StatusCode::FORBIDDEN, ACCOUNT_SUSPENDED.into()));
        }

        let info = ClientInfo::from_headers(&parts.headers);
        if info.needs_write(
            last_seen_at,
            last_client.as_deref(),
            app_version.as_deref(),
            install_source.as_deref(),
        ) {
            let pool = state.pool.clone();
            tokio::spawn(async move {
                if let Err(e) = info.write(&pool, user_id).await {
                    tracing::warn!(user_id = %user_id, error = %e, "last-seen update failed");
                }
            });
        }

        Ok(token_data.claims)
    }
}

/// Error text for a suspended account, on login and on every authenticated
/// route. The Android app matches on the 403 status, not this text.
pub const ACCOUNT_SUSPENDED: &str = "This account has been suspended";

/// How stale `users.last_seen_at` may get before an authenticated request
/// refreshes it. Keeps the write to ~1 per user per 5 minutes.
const LAST_SEEN_THROTTLE_MINUTES: i64 = 5;

/// Which client made a request, and (Android only) what build it is.
/// Android ≥ v2.23.1 sends X-Ultiq-* headers; the web dashboard is cross-
/// origin, so the browser always attaches Origin; anything else is an
/// Android build too old to send the headers.
#[derive(Debug, Clone, PartialEq)]
pub struct ClientInfo {
    pub client: &'static str,
    pub app_version: Option<String>,
    pub install_source: Option<&'static str>,
    pub device_model: Option<String>,
    pub os_version: Option<String>,
}

fn header_text(headers: &HeaderMap, name: &str) -> Option<String> {
    let v: String = headers
        .get(name)?
        .to_str()
        .ok()?
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(64)
        .collect();
    (!v.is_empty()).then_some(v)
}

impl ClientInfo {
    pub fn from_headers(headers: &HeaderMap) -> Self {
        let declared = header_text(headers, "x-ultiq-client");
        if declared.as_deref() == Some("android") {
            return Self {
                client: "android",
                app_version: header_text(headers, "x-ultiq-app-version"),
                install_source: header_text(headers, "x-ultiq-install-source").map(|s| {
                    match s.as_str() {
                        "play" => "play",
                        "apk" => "apk",
                        _ => "other",
                    }
                }),
                device_model: header_text(headers, "x-ultiq-device"),
                os_version: header_text(headers, "x-ultiq-os"),
            };
        }
        let client = if headers.contains_key("origin") {
            "web"
        } else {
            "android"
        };
        Self {
            client,
            app_version: None,
            install_source: None,
            device_model: None,
            os_version: None,
        }
    }

    /// Write when last_seen is stale, the client switched, or the Android
    /// build changed (so an update shows up immediately, not 5 min later).
    pub fn needs_write(
        &self,
        last_seen_at: Option<DateTime<Utc>>,
        last_client: Option<&str>,
        app_version: Option<&str>,
        install_source: Option<&str>,
    ) -> bool {
        let stale = last_seen_at
            .is_none_or(|t| Utc::now() - t > Duration::minutes(LAST_SEEN_THROTTLE_MINUTES));
        let client_changed = last_client != Some(self.client);
        let build_changed = self.app_version.is_some()
            && (self.app_version.as_deref() != app_version
                || self.install_source != install_source);
        stale || client_changed || build_changed
    }

    /// Android fields are COALESCEd so a web visit (or a pre-header Android
    /// build) never wipes the last known build.
    pub async fn write(&self, pool: &sqlx::PgPool, user_id: Uuid) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE users SET
                last_seen_at   = NOW(),
                last_client    = $2,
                app_version    = COALESCE($3, app_version),
                install_source = COALESCE($4, install_source),
                device_model   = COALESCE($5, device_model),
                os_version     = COALESCE($6, os_version)
              WHERE id = $1",
        )
        .bind(user_id)
        .bind(self.client)
        .bind(&self.app_version)
        .bind(self.install_source)
        .bind(&self.device_model)
        .bind(&self.os_version)
        .execute(pool)
        .await
        .map(|_| ())
    }
}

#[cfg(test)]
mod client_info_tests {
    use super::*;
    use axum::http::HeaderValue;

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (k, v) in pairs {
            h.insert(*k, HeaderValue::from_str(v).unwrap());
        }
        h
    }

    #[test]
    fn android_headers_parsed() {
        let i = ClientInfo::from_headers(&headers(&[
            ("x-ultiq-client", "android"),
            ("x-ultiq-app-version", "2.23.1 (154)"),
            ("x-ultiq-install-source", "play"),
            ("x-ultiq-device", "Google Pixel 7a"),
            ("x-ultiq-os", "Android 15 (API 35)"),
        ]));
        assert_eq!(i.client, "android");
        assert_eq!(i.app_version.as_deref(), Some("2.23.1 (154)"));
        assert_eq!(i.install_source, Some("play"));
    }

    #[test]
    fn unknown_install_source_is_other_and_values_are_capped() {
        let long = "x".repeat(200);
        let i = ClientInfo::from_headers(&headers(&[
            ("x-ultiq-client", "android"),
            ("x-ultiq-install-source", "com.sec.android.app.samsungapps"),
            ("x-ultiq-device", &long),
        ]));
        assert_eq!(i.install_source, Some("other"));
        assert_eq!(i.device_model.unwrap().len(), 64);
    }

    #[test]
    fn origin_means_web_and_nothing_means_legacy_android() {
        assert_eq!(
            ClientInfo::from_headers(&headers(&[("origin", "https://app.ultiqapp.com")])).client,
            "web"
        );
        let legacy = ClientInfo::from_headers(&HeaderMap::new());
        assert_eq!(legacy.client, "android");
        assert_eq!(legacy.app_version, None);
    }

    #[test]
    fn throttles_until_stale_or_build_changes() {
        let i = ClientInfo::from_headers(&headers(&[
            ("x-ultiq-client", "android"),
            ("x-ultiq-app-version", "2.23.1 (154)"),
            ("x-ultiq-install-source", "apk"),
        ]));
        let recent = Some(Utc::now() - Duration::minutes(1));
        assert!(!i.needs_write(recent, Some("android"), Some("2.23.1 (154)"), Some("apk")));
        assert!(i.needs_write(recent, Some("android"), Some("2.23.0 (153)"), Some("apk")));
        assert!(i.needs_write(recent, Some("web"), Some("2.23.1 (154)"), Some("apk")));
        assert!(i.needs_write(
            Some(Utc::now() - Duration::minutes(6)),
            Some("android"),
            Some("2.23.1 (154)"),
            Some("apk")
        ));
        assert!(i.needs_write(None, None, None, None));
    }
}
