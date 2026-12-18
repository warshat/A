-- Warshat migration 010: username-based identities for legacy subaccounts.
-- Additive and non-destructive. Existing owner email login remains valid.
-- Existing subusers must be provisioned with NEW passwords by the owner;
-- legacy plaintext passwords are deliberately not imported or reused.
BEGIN;

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS login_name TEXT;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='app_users_login_name_format'
      AND conrelid='app_users'::regclass
  ) THEN
    ALTER TABLE app_users ADD CONSTRAINT app_users_login_name_format
      CHECK (login_name IS NULL OR (
        length(login_name) BETWEEN 2 AND 80
        AND login_name !~ '[[:space:][:cntrl:]]'
      ));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_users_login_name_ci
  ON app_users (lower(login_name))
  WHERE login_name IS NOT NULL;

COMMENT ON COLUMN app_users.login_name IS
  'Optional case-insensitive login name for workshop subaccounts; credentials are stored only as password_hash.';

COMMIT;
