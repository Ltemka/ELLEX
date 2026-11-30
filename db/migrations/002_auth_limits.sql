CREATE TABLE IF NOT EXISTS auth_limits (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL CHECK(attempts >= 0), expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_auth_limits_expires ON auth_limits(expires);
