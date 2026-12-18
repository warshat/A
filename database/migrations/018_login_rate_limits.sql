-- Persistent login throttling. Stores only a SHA-256 identifier/IP key, never raw IP or login names.
BEGIN;

CREATE TABLE IF NOT EXISTS auth_login_attempts (
  attempt_key CHAR(64) PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_login_attempts_updated
  ON auth_login_attempts(updated_at);

COMMIT;
