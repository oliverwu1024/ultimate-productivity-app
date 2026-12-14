-- Admin user insights + account suspension.
--
-- Client info: refreshed (throttled) by the auth extractor on authenticated
-- requests. The Android app sends X-Ultiq-* headers (version, install
-- source, device, OS); the web dashboard is recognised by its Origin header.
--   last_seen_at      any authenticated request, any client
--   last_client       'android' | 'web' — the client of that request
--   app_version       Android versionName + code, e.g. '2.23.1 (154)'
--   install_source    'play' (Play Store, i.e. the AAB) | 'apk' (sideloaded)
--                     | 'other' (another store/installer); NULL = app too
--                     old to report it
--   device_model      e.g. 'Google Pixel 7a'
--   os_version        e.g. 'Android 15 (API 35)'
--
-- Suspension: suspended_at non-NULL blocks login and every authenticated
-- route until an admin lifts it.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_seen_at     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_client      TEXT,
    ADD COLUMN IF NOT EXISTS app_version      TEXT,
    ADD COLUMN IF NOT EXISTS install_source   TEXT,
    ADD COLUMN IF NOT EXISTS device_model     TEXT,
    ADD COLUMN IF NOT EXISTS os_version       TEXT,
    ADD COLUMN IF NOT EXISTS suspended_at     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS suspended_reason TEXT;

-- Seed last_seen_at from existing activity so "last seen" / "inactive 30+
-- days" are meaningful from day one instead of NULL for everyone.
UPDATE users u
   SET last_seen_at = a.ts
  FROM (
        SELECT user_id, MAX(ts) AS ts FROM (
            SELECT user_id, MAX(updated_at) AS ts FROM sleep_records         GROUP BY user_id
            UNION ALL
            SELECT user_id, MAX(updated_at)       FROM productivity_sessions GROUP BY user_id
            UNION ALL
            SELECT user_id, MAX(updated_at)       FROM checklist_items       GROUP BY user_id
            UNION ALL
            SELECT user_id, MAX(updated_at)       FROM calendar_events       GROUP BY user_id
            UNION ALL
            SELECT user_id, MAX(updated_at)       FROM ai_conversations      GROUP BY user_id
        ) t GROUP BY user_id
       ) a
 WHERE a.user_id = u.id AND u.last_seen_at IS NULL;

-- Admin user list: paged + sorted by signup or last seen.
CREATE INDEX IF NOT EXISTS idx_users_created_at   ON users (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_last_seen_at ON users (last_seen_at DESC NULLS LAST);
