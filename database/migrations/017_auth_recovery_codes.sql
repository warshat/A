BEGIN;

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS recovery_code_hash TEXT,
  ADD COLUMN IF NOT EXISTS recovery_code_created_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS auth_recovery_attempts (
  identifier_hash TEXT PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auth_recovery_attempts_lock
  ON auth_recovery_attempts(locked_until) WHERE locked_until IS NOT NULL;

COMMIT;
