-- Per-user override of the daily AI request cap, set from the admin
-- dashboard (e.g. a lower cap for the Google Play reviewer account).
-- NULL = the tier default (free / Pro, see ai.rs).
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS ai_daily_limit INTEGER
        CHECK (ai_daily_limit IS NULL OR ai_daily_limit >= 0);
