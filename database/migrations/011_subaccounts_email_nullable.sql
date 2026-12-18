-- Warshat migration 011: username-only subaccounts and profile phone field.
-- Existing owner email addresses and their uniqueness are preserved.
BEGIN;
ALTER TABLE app_users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS phone TEXT;
COMMIT;
